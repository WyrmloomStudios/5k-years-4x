using System.Linq;
using NUnit.Framework;
using Game.Mail;

namespace Game.Mail.Tests
{
    public class MailStoreTests
    {
        private class FakeMail : IMailItem, IMailDeletable
        {
            public string Id { get; set; }
            public string Category { get; set; }
            public bool IsRead { get; set; }
            public bool IsClaimed { get; set; }
            public bool IsFavorite { get; set; }
            public bool HasAttachments { get; set; }
            public System.DateTime CreatedAt { get; set; }
        }

        private static readonly System.DateTime Epoch = new System.DateTime(2026, 1, 1, 0, 0, 0, System.DateTimeKind.Utc);
        private static int olderSequence;
        private static int newerSequence;

        private static FakeMail M(string id, bool read = false, string category = "system")
            => new FakeMail { Id = id, Category = category, IsRead = read, CreatedAt = Epoch.AddSeconds(-++olderSequence) };

        private static FakeMail Fresh(string id, bool read = false, string category = "system")
            => new FakeMail { Id = id, Category = category, IsRead = read, CreatedAt = Epoch.AddSeconds(++newerSequence) };

        private static MailStore<FakeMail> StoreWith(params FakeMail[] mail)
        {
            var store = new MailStore<FakeMail>();
            store.AppendPage(mail);
            return store;
        }

        [Test]
        public void AdjustUnread_ClampsAtZero()
        {
            var store = new MailStore<FakeMail>();
            store.SetUnreadCount(1);
            Assert.AreEqual(0, store.AdjustUnread(-5));
        }

        [Test]
        public void SetUnreadCount_ClampsNegativeToZero()
        {
            var store = new MailStore<FakeMail>();
            Assert.AreEqual(0, store.SetUnreadCount(-3));
        }

        [Test]
        public void MarkReadLocal_MarksUnreadAndDecrements()
        {
            var store = StoreWith(M("a"));
            store.SetUnreadCount(1);

            Assert.IsTrue(store.MarkReadLocal("a"));
            Assert.IsTrue(store.Items[0].IsRead);
            Assert.AreEqual(0, store.UnreadCount);
        }

        [Test]
        public void MarkReadLocal_NoOpWhenAlreadyReadOrMissing()
        {
            var store = StoreWith(M("a", read: true));
            store.SetUnreadCount(0);

            Assert.IsFalse(store.MarkReadLocal("a"));
            Assert.IsFalse(store.MarkReadLocal("missing"));
            Assert.AreEqual(0, store.UnreadCount);
        }

        [Test]
        public void QueueRead_QueuesUnreadDedupsAndSkipsReadOrMissing()
        {
            var store = StoreWith(M("a"), M("b"), M("c", read: true));
            store.SetUnreadCount(2);

            var queued = store.QueueRead(new[] { "a", "a", "b", "c", "missing", "" });

            CollectionAssert.AreEquivalent(new[] { "a", "b" }, queued);
            Assert.AreEqual(2, store.PendingReadCount);
            Assert.AreEqual(0, store.UnreadCount);
            Assert.IsTrue(store.Items.All(m => m.IsRead));
        }

        [Test]
        public void QueueRead_SecondQueueOfSameIdIsSkipped()
        {
            var store = StoreWith(M("a"));
            store.SetUnreadCount(1);

            store.QueueRead(new[] { "a" });
            var second = store.QueueRead(new[] { "a" });

            Assert.IsEmpty(second);
            Assert.AreEqual(1, store.PendingReadCount);
        }

        [Test]
        public void TakePendingReads_ReturnsAndClears()
        {
            var store = StoreWith(M("a"), M("b"));
            store.QueueRead(new[] { "a", "b" });

            var taken = store.TakePendingReads();

            CollectionAssert.AreEquivalent(new[] { "a", "b" }, taken);
            Assert.AreEqual(0, store.PendingReadCount);
        }

        [Test]
        public void QueueDelete_RemovesDeletableAndDecrementsUnread()
        {
            var store = StoreWith(M("a"), M("b", read: true));
            store.SetUnreadCount(1);

            var removed = store.QueueDelete(new[] { "a" });

            CollectionAssert.AreEqual(new[] { "a" }, removed);
            Assert.AreEqual(1, store.Items.Count);
            Assert.AreEqual(0, store.UnreadCount);
            Assert.AreEqual(1, store.PendingDeleteCount);
        }

        [Test]
        public void QueueDelete_SkipsFavorited()
        {
            var store = StoreWith(new FakeMail { Id = "a", IsFavorite = true });

            var removed = store.QueueDelete(new[] { "a" });

            Assert.IsEmpty(removed);
            Assert.AreEqual(1, store.Items.Count);
        }

        [Test]
        public void QueueDelete_SkipsUnclaimedAttachments()
        {
            var store = StoreWith(new FakeMail { Id = "a", HasAttachments = true, IsClaimed = false });

            var removed = store.QueueDelete(new[] { "a" });

            Assert.IsEmpty(removed);
            Assert.AreEqual(1, store.Items.Count);
        }

        [Test]
        public void QueueDelete_AllowsClaimedAttachments()
        {
            var store = StoreWith(new FakeMail { Id = "a", HasAttachments = true, IsClaimed = true });

            var removed = store.QueueDelete(new[] { "a" });

            CollectionAssert.AreEqual(new[] { "a" }, removed);
            Assert.IsEmpty(store.Items);
        }

        [Test]
        public void QueueDelete_SkipsMissingAndDuplicates()
        {
            var store = StoreWith(M("a"));

            store.QueueDelete(new[] { "a" });
            var again = store.QueueDelete(new[] { "a", "missing", "" });

            Assert.IsEmpty(again);
            Assert.AreEqual(1, store.PendingDeleteCount);
        }

        [Test]
        public void QueueDelete_SupersedesPendingRead()
        {
            var store = StoreWith(M("a"));
            store.SetUnreadCount(1);

            store.QueueRead(new[] { "a" });
            Assert.AreEqual(1, store.PendingReadCount);

            store.QueueDelete(new[] { "a" });
            Assert.AreEqual(0, store.PendingReadCount);
            Assert.AreEqual(1, store.PendingDeleteCount);
        }

        [Test]
        public void RestoreRemoved_ReinsertsAtOriginalIndexAndRestoresUnread()
        {
            var store = StoreWith(M("a"), M("b"), M("c"));
            store.SetUnreadCount(3);

            store.QueueDelete(new[] { "b" });
            Assert.AreEqual(new[] { "a", "c" }, store.Items.Select(m => m.Id).ToArray());
            Assert.AreEqual(2, store.UnreadCount);

            store.RestoreRemoved(new[] { "b" });
            Assert.AreEqual(new[] { "a", "b", "c" }, store.Items.Select(m => m.Id).ToArray());
            Assert.AreEqual(3, store.UnreadCount);
        }

        [Test]
        public void RestoreRemoved_MultipleKeepStableOrder()
        {
            var store = StoreWith(M("a"), M("b"), M("c"), M("d"));

            store.QueueDelete(new[] { "b", "c" });
            Assert.AreEqual(new[] { "a", "d" }, store.Items.Select(m => m.Id).ToArray());

            store.RestoreRemoved(new[] { "c", "b" });
            Assert.AreEqual(new[] { "a", "b", "c", "d" }, store.Items.Select(m => m.Id).ToArray());
        }

        [Test]
        public void ConfirmDeletes_PreventsRestore()
        {
            var store = StoreWith(M("a"));
            store.QueueDelete(new[] { "a" });

            store.ConfirmDeletes(new[] { "a" });
            store.RestoreRemoved(new[] { "a" });

            Assert.IsEmpty(store.Items);
        }

        [Test]
        public void MarkClaimedLocal_SetsClaimedClearsAttachmentsAndMarksRead()
        {
            var store = StoreWith(new FakeMail { Id = "a", HasAttachments = true, IsRead = false });
            store.SetUnreadCount(1);

            var entry = store.MarkClaimedLocal("a");

            Assert.IsNotNull(entry);
            Assert.IsTrue(entry.IsClaimed);
            Assert.IsFalse(entry.HasAttachments);
            Assert.IsTrue(entry.IsRead);
            Assert.AreEqual(0, store.UnreadCount);
        }

        [Test]
        public void MarkClaimedLocal_ReturnsNullWhenMissing()
        {
            var store = new MailStore<FakeMail>();
            Assert.IsNull(store.MarkClaimedLocal("nope"));
        }

        [Test]
        public void ReceiveMail_IncrementsUnreadAndInsertsAtFront()
        {
            var store = StoreWith(M("a"));

            bool inserted = store.ReceiveMail(Fresh("b"));

            Assert.IsTrue(inserted);
            Assert.AreEqual("b", store.Items[0].Id);
            Assert.AreEqual(1, store.UnreadCount);
        }

        [Test]
        public void ReceiveMail_CountsUnreadButDoesNotInsertWhenCategoryMismatch()
        {
            var store = new MailStore<FakeMail>();
            store.Reset("war");

            bool inserted = store.ReceiveMail(Fresh("b", category: "trade"));

            Assert.IsFalse(inserted);
            Assert.IsEmpty(store.Items);
            Assert.AreEqual(1, store.UnreadCount);
        }

        [Test]
        public void ReceiveMail_InsertsWhenCategoryMatches()
        {
            var store = new MailStore<FakeMail>();
            store.Reset("war");

            Assert.IsTrue(store.ReceiveMail(Fresh("b", category: "war")));
            Assert.AreEqual("b", store.Items[0].Id);
        }

        [Test]
        public void ReceiveMail_ReadMailDoesNotChangeUnread()
        {
            var store = new MailStore<FakeMail>();

            store.ReceiveMail(M("b", read: true));

            Assert.AreEqual(0, store.UnreadCount);
        }

        [Test]
        public void SetFavoriteLocal_TogglesAndReportsPrevious()
        {
            var store = StoreWith(new FakeMail { Id = "a", IsFavorite = false });

            var change = store.SetFavoriteLocal("a", true);

            Assert.IsTrue(change.Found);
            Assert.IsFalse(change.Previous);
            Assert.IsTrue(change.Entry.IsFavorite);
        }

        [Test]
        public void RevertFavorite_RestoresPreviousValue()
        {
            var store = StoreWith(new FakeMail { Id = "a", IsFavorite = false });

            var change = store.SetFavoriteLocal("a", true);
            store.RevertFavorite("a", change.Previous);

            Assert.IsFalse(store.Items[0].IsFavorite);
        }

        [Test]
        public void SetFavoriteLocal_NotFoundForMissing()
        {
            var store = new MailStore<FakeMail>();
            Assert.IsFalse(store.SetFavoriteLocal("nope", true).Found);
        }

        [Test]
        public void Reset_ClearsItemsAndSetsCategory()
        {
            var store = StoreWith(M("a"), M("b"));

            store.Reset("trade");

            Assert.IsEmpty(store.Items);
            Assert.AreEqual("trade", store.CategoryFilter);
        }

        [Test]
        public void Select_ReturnsCachedViewWithoutClearingIt()
        {
            var store = StoreWith(M("a"));
            store.Reset("war");
            store.AppendPage(new[] { M("w", category: "war") });

            Assert.IsTrue(store.Select(null));
            Assert.AreEqual("a", store.Items[0].Id);
            Assert.IsTrue(store.Select("war"));
            Assert.AreEqual("w", store.Items[0].Id);
            Assert.IsFalse(store.Select("trade"));
        }

        [Test]
        public void SameMailInTwoViews_SharesState()
        {
            var store = StoreWith(M("w", category: "war"));
            store.Reset("war");
            store.AppendPage(new[] { M("w", category: "war") });

            store.MarkReadLocal("w");
            store.Select(null);

            Assert.IsTrue(store.Items[0].IsRead);
            Assert.AreSame(store.Items[0], store.ItemsFor("war")[0]);
        }

        [Test]
        public void QueueDelete_RemovesFromEveryViewAndRestoreReturnsIt()
        {
            var store = StoreWith(M("a"), M("w", read: true, category: "war"));
            store.Reset("war");
            store.AppendPage(new[] { M("w", read: true, category: "war") });

            store.QueueDelete(new[] { "w" });
            Assert.IsEmpty(store.ItemsFor("war"));
            Assert.AreEqual(1, store.ItemsFor(null).Count);

            store.RestoreRemoved(new[] { "w" });
            Assert.AreEqual("w", store.ItemsFor("war")[0].Id);
            Assert.AreEqual("w", store.ItemsFor(null)[1].Id);
        }

        [Test]
        public void ReceiveMail_AlsoUpdatesCachedCategoryView()
        {
            var store = StoreWith(M("a"));
            store.Reset("war");
            store.AppendPage(new FakeMail[0]);
            store.Select(null);

            Assert.IsTrue(store.ReceiveMail(Fresh("w", category: "war")));
            Assert.AreEqual("w", store.ItemsFor("war")[0].Id);
            Assert.IsEmpty(store.ItemsFor("trade") ?? new System.Collections.Generic.List<FakeMail>());
        }

        [Test]
        public void InsertNewer_AddsOnlyUnknownMailNewestFirst()
        {
            var store = StoreWith(M("a"));

            FakeMail b = Fresh("b");
            FakeMail c = Fresh("c");
            int inserted = store.InsertNewer(null, new[] { c, b, M("a") });

            Assert.AreEqual(2, inserted);
            Assert.AreEqual(new[] { "c", "b", "a" }, store.Items.Select(mail => mail.Id).ToArray());
        }

        [Test]
        public void Favoriting_UpdatesACachedFavoritesView()
        {
            var store = StoreWith(M("a"), M("b"));
            store.Reset("favorite");
            store.AppendPage(new FakeMail[0]);
            store.Select(null);

            store.SetFavoriteLocal("b", true);
            Assert.AreEqual(new[] { "b" }, store.ItemsFor("favorite").Select(mail => mail.Id).ToArray());

            store.SetFavoriteLocal("b", false);
            Assert.IsEmpty(store.ItemsFor("favorite"));
        }

        [Test]
        public void AppendPage_KeepsTheHeldInstanceAndItsLocalReadState()
        {
            var store = StoreWith(M("a"));
            store.QueueRead(new[] { "a" });

            store.Reset("system");
            store.AppendPage(new[] { new FakeMail { Id = "a", Category = "system", IsRead = false } });

            Assert.IsTrue(store.Items[0].IsRead);
            Assert.AreSame(store.ItemsFor(null)[0], store.Items[0]);
        }

        [Test]
        public void DeletedMail_DoesNotReturnFromALateResponse()
        {
            var store = StoreWith(M("a", read: true), M("b", read: true));
            store.QueueDelete(new[] { "a" });
            store.TakePendingDeletes();

            store.AppendPage(new[] { M("a", read: true) });
            store.InsertNewer(null, new[] { Fresh("a", read: true) });

            Assert.AreEqual(new[] { "b" }, store.Items.Select(mail => mail.Id).ToArray());
        }

        [Test]
        public void RowsFetchedForOneTab_DoNotMoveAnotherTabsSyncPoint()
        {
            var store = StoreWith(M("a"));
            System.DateTime? allSynced = store.SyncedThrough(null);
            store.Reset("war");

            store.InsertNewer("war", new[] { Fresh("w", category: "war") });

            Assert.AreEqual(allSynced, store.SyncedThrough(null));
            Assert.IsFalse(store.ItemsFor(null).Exists(mail => mail.Id == "w"));
        }

        [Test]
        public void ReceiveMail_IgnoresADuplicateWithoutCountingItTwice()
        {
            var store = new MailStore<FakeMail>();
            FakeMail mail = Fresh("x");

            store.ReceiveMail(mail);
            store.ReceiveMail(mail);

            Assert.AreEqual(1, store.UnreadCount);
        }

        [Test]
        public void ConfirmedDelete_StaysGoneWhenAnOlderResponseArrives()
        {
            var store = StoreWith(M("a", read: true), M("b", read: true));
            store.QueueDelete(new[] { "a" });
            store.ConfirmDeletes(store.TakePendingDeletes());

            store.AppendPage(new[] { M("a", read: true) });

            Assert.AreEqual(new[] { "b" }, store.Items.Select(mail => mail.Id).ToArray());
        }

        [Test]
        public void PendingFavorite_IsAppliedWhenFavoritesFirstLoads()
        {
            var store = StoreWith(M("a"), M("b"));
            store.SetFavoriteLocal("b", true);

            store.Reset("favorite");
            store.AppendPage(new FakeMail[0]);

            Assert.AreEqual(new[] { "b" }, store.Items.Select(mail => mail.Id).ToArray());
        }

        [Test]
        public void RestoreRemoved_KeepsDateOrderAfterNewerMailArrived()
        {
            var store = StoreWith(M("a", read: true), M("b", read: true), M("c", read: true));
            store.QueueDelete(new[] { "b" });
            store.ReceiveMail(Fresh("n", read: true));

            store.RestoreRemoved(store.TakePendingDeletes());

            Assert.AreEqual(new[] { "n", "a", "b", "c" }, store.Items.Select(mail => mail.Id).ToArray());
        }

        [Test]
        public void AppendPage_NullIsSafe()
        {
            var store = StoreWith(M("a"));
            store.AppendPage(null);
            Assert.AreEqual(1, store.Items.Count);
        }
    }
}
