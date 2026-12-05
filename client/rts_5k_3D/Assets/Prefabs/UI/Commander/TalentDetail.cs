using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class TalentDetail : MonoBehaviour
{
    [SerializeField] private TextMeshProUGUI talentPointsSpentTMP;
    [SerializeField] private Image talentIcon;
    [SerializeField] private Button investButton;
    [SerializeField] private TooltipTrigger tooltipTrigger;

    [SerializeField] private Color unspentTint = new Color(0.5f, 0.5f, 0.5f, 1f);
    [SerializeField] private Color investedTint = Color.white;
    [SerializeField] private Color lockedPointsColor = new Color(0.5f, 0.5f, 0.5f, 1f);
    [SerializeField] private Color unlockedPointsColor = Color.white;

    private CommanderTalentsMenu owner;
    private Talent boundTalent;
    private string boundIconKey;

    public void Bind(
        CommanderTalentsResponse talents,
        TalentTree tree,
        Talent talent,
        CommanderTalentsMenu owner)
    {
        this.owner = owner;
        boundTalent = talent;

        bool isUnlocked = TalentRules.IsUnlocked(tree, talent);

        if (talentPointsSpentTMP != null)
        {
            talentPointsSpentTMP.text = $"{talent.Rank}/{talent.MaxRank}";
            talentPointsSpentTMP.color = isUnlocked ? unlockedPointsColor : lockedPointsColor;
        }

        if (tooltipTrigger != null)
        {
            int previewRank = Mathf.Max(1, talent.Rank);
            tooltipTrigger.SetContent(
                talent.Name,
                SkillFormatter.Format(talent.DescriptionTemplate, talent.Effects, previewRank));
        }

        if (talentIcon != null)
        {
            talentIcon.color = talent.Rank > 0 ? investedTint : unspentTint;
            if (boundIconKey != talent.IconKey)
            {
                boundIconKey = talent.IconKey;
                AddressableLoader.For(gameObject).LoadSprite(
                    talent.IconKey,
                    (sprite) => { if (talentIcon != null) talentIcon.sprite = sprite; });
            }
        }

        if (investButton != null)
        {
            investButton.onClick.RemoveListener(OnInvestClicked);
            investButton.onClick.AddListener(OnInvestClicked);
            investButton.interactable = TalentRules.CanInvest(talents, tree, talent);
        }
    }

    private void OnInvestClicked()
    {
        if (owner == null || boundTalent == null) return;
        owner.Invest(boundTalent.TalentId);
    }
}
