using NUnit.Framework;
using Game.Mail;

namespace Game.Mail.Tests
{
    public class MailDeleteRulesTests
    {
        private class FakeMail : IMailDeletable
        {
            public bool HasAttachments { get; set; }
            public bool IsClaimed { get; set; }
            public bool IsFavorite { get; set; }
        }

        [Test]
        public void PlainMail_CanBeDeleted()
        {
            var mail = new FakeMail();
            Assert.IsTrue(MailDeleteRules.CanDelete(mail));
            Assert.AreEqual(MailDeleteBlockReason.None, MailDeleteRules.GetBlockReason(mail));
        }

        [Test]
        public void UnclaimedAttachments_IsBlocked()
        {
            var mail = new FakeMail { HasAttachments = true, IsClaimed = false };
            Assert.IsFalse(MailDeleteRules.CanDelete(mail));
            Assert.AreEqual(
                MailDeleteBlockReason.UnclaimedAttachments,
                MailDeleteRules.GetBlockReason(mail));
        }

        [Test]
        public void ClaimedAttachments_CanBeDeleted()
        {
            var mail = new FakeMail { HasAttachments = true, IsClaimed = true };
            Assert.IsTrue(MailDeleteRules.CanDelete(mail));
        }

        [Test]
        public void Favorited_IsBlocked()
        {
            var mail = new FakeMail { IsFavorite = true };
            Assert.IsFalse(MailDeleteRules.CanDelete(mail));
            Assert.AreEqual(MailDeleteBlockReason.Favorited, MailDeleteRules.GetBlockReason(mail));
        }

        [Test]
        public void UnclaimedAttachments_TakePrecedenceOverFavorite()
        {
            var mail = new FakeMail { HasAttachments = true, IsClaimed = false, IsFavorite = true };
            Assert.AreEqual(
                MailDeleteBlockReason.UnclaimedAttachments,
                MailDeleteRules.GetBlockReason(mail));
        }

        [Test]
        public void Null_IsTreatedAsDeletable()
        {
            Assert.IsTrue(MailDeleteRules.CanDelete(null));
            Assert.AreEqual(MailDeleteBlockReason.None, MailDeleteRules.GetBlockReason(null));
        }
    }
}
