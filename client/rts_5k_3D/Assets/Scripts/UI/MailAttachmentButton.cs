using Cysharp.Threading.Tasks;

public class MailAttachmentButton : ItemButton
{
    private MailDetail owner;

    public void Bind(MailDetail owner, InventoryItem item)
    {
        this.owner = owner;
        SetItem(item);
    }

    protected override void OnClick()
    {
        owner?.ClaimAttachment(this).Forget();
    }
}
