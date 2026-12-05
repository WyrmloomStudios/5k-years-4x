using UnityEngine;
using TMPro;
using System.Collections.Generic;
using Cysharp.Threading.Tasks;
using UnityEngine.UI;

public class MailDetail : MonoBehaviour
{
    [Header("References")]
    [SerializeField] private TextMeshProUGUI actionSubjectText;
    [SerializeField] private TextMeshProUGUI senderText;
    [SerializeField] private TextMeshProUGUI timeText;
    [SerializeField] private TextMeshProUGUI bodyText;
    [SerializeField] private GameObject attachmentContainer;
    [SerializeField] private ScrollRect bodyScrollRect;
    [SerializeField] private Button deleteMailButton;
    [SerializeField] private Button claimAttachmentsButton;
    [SerializeField] private Button favoriteButton;
    [SerializeField] private BattleReportView battleReportView;

    [Header("Favorite")]
    [SerializeField] private Color favoritedColor = Color.yellow;
    [SerializeField] private Color unfavoritedColor = Color.white;

    private const string SkillLinkPrefix = "skill:";

    private MailDetailDto mailDetailDto;
    private readonly List<MailAttachmentButton> spawnedButtons = new List<MailAttachmentButton>();
    private Dictionary<string, ReportSkillDto> reportSkills = new Dictionary<string, ReportSkillDto>();

    private void Awake()
    {
        deleteMailButton.onClick.AddListener(OnDeleteMailButtonClick);
        claimAttachmentsButton.onClick.AddListener(OnClaimAttachmentsButtonClick);
        favoriteButton.onClick.AddListener(OnFavoriteButtonClick);

        TextLinkTooltip linkTooltip = bodyText.GetComponent<TextLinkTooltip>();
        if (linkTooltip == null) linkTooltip = bodyText.gameObject.AddComponent<TextLinkTooltip>();
        linkTooltip.Resolve = ResolveLink;

        if (battleReportView != null)
        {
            battleReportView.TextPageRequested += ShowBodyPage;
            battleReportView.SummaryRequested += () => SetBodyVisible(false);
        }
    }

    private void ShowBodyPage(string text)
    {
        bodyText.text = text;
        SetBodyVisible(true);
        ResetBodyScroll();
    }

    private void SetBodyVisible(bool visible)
    {
        if (bodyScrollRect == null) return;
        CanvasGroup group = bodyScrollRect.GetComponent<CanvasGroup>();
        if (group == null) group = bodyScrollRect.gameObject.AddComponent<CanvasGroup>();
        group.alpha = visible ? 1f : 0f;
        group.interactable = visible;
        group.blocksRaycasts = visible;
    }

    private TooltipData ResolveLink(string linkId)
    {
        if (string.IsNullOrEmpty(linkId) || !linkId.StartsWith(SkillLinkPrefix)) return null;
        if (!reportSkills.TryGetValue(linkId.Substring(SkillLinkPrefix.Length), out ReportSkillDto skill)) return null;
        return new TooltipData(skill.Name, $"{SkillHeader(skill)}\n{SkillFormatter.Format(skill, skill.Level)}");
    }

    private static string SkillHeader(ReportSkillDto skill)
    {
        string type = string.IsNullOrEmpty(skill.Type) ? "Skill" : skill.Type;
        string kind = type == "active" && skill.RageRequirement > 0
            ? $"Active · {skill.RageRequirement} Rage"
            : char.ToUpperInvariant(type[0]) + type.Substring(1);
        return $"<color=#9AA3AD>{kind} · Level {skill.Level}</color>";
    }

    private static Dictionary<string, ReportSkillDto> ReadReportSkills(MailDetailDto detail)
    {
        if (detail?.Payload == null || !detail.Payload.TryGetValue("skills", out object raw) || raw == null)
            return new Dictionary<string, ReportSkillDto>();
        return Newtonsoft.Json.Linq.JToken.FromObject(raw).ToObject<Dictionary<string, ReportSkillDto>>()
            ?? new Dictionary<string, ReportSkillDto>();
    }

    public void InjectDetails(MailDetailDto mailDetailDto)
    {
        this.mailDetailDto = mailDetailDto;
        if (mailDetailDto == null) return;
        actionSubjectText.text = mailDetailDto.Title ?? "";
        senderText.text = mailDetailDto.SenderName ?? "";
        senderText.gameObject.SetActive(!string.IsNullOrEmpty(mailDetailDto.SenderName));
        timeText.text = mailDetailDto.CreatedAt.ToString("g");
        reportSkills = ReadReportSkills(mailDetailDto);
        BattleMailReport report = battleReportView != null ? BattleMailReport.From(mailDetailDto) : null;
        if (report != null)
        {
            battleReportView.Show(report, mailDetailDto.Body);
        }
        else
        {
            if (battleReportView != null) battleReportView.Hide();
            ShowBodyPage(mailDetailDto.Body);
        }

        UpdateFavoriteVisual();

        ClearAttachments();
        if (mailDetailDto.HasAttachments && mailDetailDto.Attachments != null)
        {
            foreach (MailAttachmentDto attachment in mailDetailDto.Attachments)
                SpawnAttachment(InventoryItem.FromMailAttachmentDto(attachment));
        }
        RefreshAttachmentVisibility();
    }

    private void ResetBodyScroll()
    {
        if (bodyScrollRect == null) return;

        if (bodyScrollRect.content != null)
            LayoutRebuilder.ForceRebuildLayoutImmediate(bodyScrollRect.content);

        bodyScrollRect.verticalNormalizedPosition = 1f;
    }

    private MailAttachmentButton SpawnAttachment(InventoryItem item)
    {
        MailAttachmentButton button = MailManager.instance.mailAttachmentButtonPool.Get();
        button.transform.SetParent(attachmentContainer.transform, false);
        button.transform.SetAsLastSibling();
        button.Bind(this, item);
        spawnedButtons.Add(button);
        return button;
    }

    private void RefreshAttachmentVisibility()
    {
        if (attachmentContainer != null) attachmentContainer.SetActive(spawnedButtons.Count > 0);
    }

    private void ClearAttachments()
    {
        foreach (MailAttachmentButton button in spawnedButtons)
            MailManager.instance.mailAttachmentButtonPool.Release(button);
        spawnedButtons.Clear();
    }

    public async UniTask<MailAttachmentClaimResponse> ClaimAttachment(MailAttachmentButton button)
    {
        InventoryItem item = button?.GetItem();
        if (item == null) return null;

        if (!spawnedButtons.Remove(button)) return null;

        MailManager.instance.mailAttachmentButtonPool.Release(button);
        bool provisional = Inventory.Instance != null && Inventory.Instance.AddItemLocal(item);

        MailAttachmentClaimResponse res =
            await MailManager.instance.ClaimAttachment(item.GetId());

        if (res == null)
        {
            Inventory.Instance?.RemoveItemLocal(item);
            SpawnAttachment(item);
        }
        else if (provisional)
        {
            Inventory.Instance?.RefreshInventory();
        }
        else if (res.MailFullyClaimed && mailDetailDto != null)
        {
            mailDetailDto.HasAttachments = false;
        }
        RefreshAttachmentVisibility();

        return res;
    }

    private void OnDeleteMailButtonClick()
    {
        if (mailDetailDto == null) return;

        switch (Game.Mail.MailDeleteRules.GetBlockReason(mailDetailDto))
        {
            case Game.Mail.MailDeleteBlockReason.UnclaimedAttachments:
                Debug.Log("[MailDetail] Claim attachments before deleting this mail.");
                return;
            case Game.Mail.MailDeleteBlockReason.Favorited:
                Debug.Log("[MailDetail] Unfavorite this mail before deleting it.");
                return;
        }

        MailManager.instance.DeleteMail(mailDetailDto.Id);
    }

    private async void OnClaimAttachmentsButtonClick()
    {
        List<MailAttachmentButton> snapshot = new List<MailAttachmentButton>(spawnedButtons);
        foreach (MailAttachmentButton button in snapshot)
            await ClaimAttachment(button);
    }

    private void OnFavoriteButtonClick()
    {
        if (mailDetailDto == null) return;

        mailDetailDto.IsFavorite = !mailDetailDto.IsFavorite;
        UpdateFavoriteVisual();
        MailManager.instance.SetFavorite(mailDetailDto.Id, mailDetailDto.IsFavorite).Forget();
    }

    private void UpdateFavoriteVisual()
    {
        if (favoriteButton == null || favoriteButton.image == null) return;
        bool fav = mailDetailDto != null && mailDetailDto.IsFavorite;
        favoriteButton.image.color = fav ? favoritedColor : unfavoritedColor;
    }

    private void OnDisable()
    {
        ClearAttachments();
    }
}
