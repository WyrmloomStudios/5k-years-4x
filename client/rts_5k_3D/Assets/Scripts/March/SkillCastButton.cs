using System.Collections;
using System.Linq;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class SkillCastButton : MonoBehaviour
{
    [Header("References")]
    [SerializeField] private GameObject root;
    [SerializeField] private Button button;
    [SerializeField] private Image skillIcon;
    [Tooltip("Optional. Image Type = Filled; shows rage toward this skill's requirement.")]
    [SerializeField] private Image chargeFill;
    [Tooltip("Optional. Shown while the skill is ready to cast.")]
    [SerializeField] private GameObject readyGlow;
    [Tooltip("Optional. Skill name, or the reason a cast was refused.")]
    [SerializeField] private TMP_Text statusText;

    [Header("Settings")]
    [Tooltip("Re-enable the button if no cast or refusal comes back in this long.")]
    [SerializeField] private float pendingTimeoutSeconds = 2f;
    [SerializeField] private float statusFlashSeconds = 1.5f;

    private string marchId;
    private Skill skill;
    private float rage;
    private bool inCombat;
    private bool isPending;
    private float pendingSince;
    private Coroutine statusFlashRoutine;

    private GameObject Root => root != null ? root : gameObject;
    private bool IsReady => inCombat && skill != null && rage >= skill.RageRequirement;

    private void Awake()
    {
        if (button != null) button.onClick.AddListener(OnClicked);
    }

    public void Configure(string marchId, KingdomCommander commander)
    {
        this.marchId = marchId;
        skill = FirstActiveSkill(commander);
        isPending = false;
        StopStatusFlash();

        if (skillIcon != null) skillIcon.sprite = null;
        if (skill != null && skillIcon != null && !string.IsNullOrEmpty(skill.IconKey))
        {
            AddressableLoader.For(gameObject).LoadSprite(skill.IconKey, sprite =>
            {
                if (skillIcon != null) skillIcon.sprite = sprite;
            }, "skillIcon");
        }

        Refresh();
    }

    public void SetInCombat(bool value)
    {
        inCombat = value;
        if (!inCombat)
        {
            isPending = false;
            rage = 0f;
        }
        Refresh();
    }

    public void SetRage(float value)
    {
        rage = value;
        Refresh();
    }

    public void OnCast(BattleSkillCastEntry cast)
    {
        isPending = false;
        FlashStatus(cast != null && !string.IsNullOrEmpty(cast.skillName) ? cast.skillName : "Cast");
        Refresh();
    }

    public void OnRejected(string error)
    {
        isPending = false;
        FlashStatus(RejectionText(error));
        Refresh();
    }

    private void Update()
    {
        if (isPending && Time.time - pendingSince > pendingTimeoutSeconds)
        {
            isPending = false;
            Refresh();
        }
    }

    private void OnClicked()
    {
        if (isPending || string.IsNullOrEmpty(marchId) || skill == null) return;
        if (!IsReady)
        {
            FlashStatus(inCombat ? "Not enough rage" : "Not in battle");
            return;
        }

        isPending = true;
        pendingSince = Time.time;
        ColyseusManager.Instance?.SendCastSkill(marchId, skill.SkillId);
        Refresh();
    }

    private void Refresh()
    {
        bool visible = skill != null && !string.IsNullOrEmpty(marchId);
        Root.SetActive(visible);
        if (statusText != null) statusText.gameObject.SetActive(visible);
        if (!visible) return;

        if (button != null) button.interactable = IsReady && !isPending;
        if (chargeFill != null)
        {
            float fraction = skill.RageRequirement > 0 ? rage / skill.RageRequirement : 0f;
            chargeFill.fillAmount = inCombat ? Mathf.Clamp01(fraction) : 0f;
        }
        if (readyGlow != null) readyGlow.SetActive(IsReady && !isPending);
        if (statusText != null && statusFlashRoutine == null) statusText.text = skill.Name;
    }

    private void FlashStatus(string message)
    {
        if (statusText == null) return;
        StopStatusFlash();
        statusFlashRoutine = StartCoroutine(FlashStatusRoutine(message));
    }

    private void StopStatusFlash()
    {
        if (statusFlashRoutine == null) return;
        StopCoroutine(statusFlashRoutine);
        statusFlashRoutine = null;
    }

    private IEnumerator FlashStatusRoutine(string message)
    {
        statusText.text = message;
        yield return new WaitForSeconds(statusFlashSeconds);
        statusFlashRoutine = null;
        if (skill != null) statusText.text = skill.Name;
    }

    private static string RejectionText(string error)
    {
        switch (error)
        {
            case "NOT_ENOUGH_RAGE": return "Not enough rage";
            case "SILENCED": return "Silenced";
            case "NOT_IN_BATTLE": return "Not in battle";
            case "NOT_YOUR_MARCH": return "Not your march";
            case "SKILL_NOT_FOUND": return "No active skill";
            default: return "Cast refused";
        }
    }

    private static Skill FirstActiveSkill(KingdomCommander commander)
    {
        if (commander == null) return null;

        var kit = (commander.NativeSkills ?? new KingdomCommanderSkill[0])
            .Concat(commander.CustomSkills ?? new KingdomCommanderSkill[0]);
        return kit.FirstOrDefault(s => s != null && s.Type == "active" && s.RageRequirement > 0);
    }
}
