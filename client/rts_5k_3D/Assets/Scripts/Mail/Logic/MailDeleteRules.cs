namespace Game.Mail
{
    public interface IMailDeletable
    {
        bool HasAttachments { get; }
        bool IsClaimed { get; }
        bool IsFavorite { get; }
    }

    public enum MailDeleteBlockReason
    {
        None,
        UnclaimedAttachments,
        Favorited,
    }

    public static class MailDeleteRules
    {
        public static MailDeleteBlockReason GetBlockReason(IMailDeletable mail)
        {
            if (mail == null) return MailDeleteBlockReason.None;
            if (mail.HasAttachments && !mail.IsClaimed)
                return MailDeleteBlockReason.UnclaimedAttachments;
            if (mail.IsFavorite)
                return MailDeleteBlockReason.Favorited;
            return MailDeleteBlockReason.None;
        }

        public static bool CanDelete(IMailDeletable mail) =>
            GetBlockReason(mail) == MailDeleteBlockReason.None;
    }
}
