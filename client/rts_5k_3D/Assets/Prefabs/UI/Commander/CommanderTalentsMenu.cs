using System.Collections.Generic;
using Cysharp.Threading.Tasks;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class CommanderTalentsMenu : MenuPanel
{
    [SerializeField] private GameObject talentTreePrefab;
    [SerializeField] private GameObject talentDetailPrefab;
    [SerializeField] private Transform talentGroupContainer;
    [SerializeField] private TextMeshProUGUI remainingPointsLabel;
    [SerializeField] private Button applyButton;
    [SerializeField] private Button revertButton;
    [SerializeField] private Button closeButton;

    private readonly Dictionary<string, TalentTreeUI> treesByTreeId =
        new Dictionary<string, TalentTreeUI>();
    private readonly List<string> staleTreeIds = new List<string>();
    private readonly Dictionary<string, int> baselineRankByTalentId =
        new Dictionary<string, int>();

    private string kingdomCommanderId;
    private CommanderTalentsResponse talents;
    private bool isApplying;

    private void Awake()
    {
        if (applyButton != null) applyButton.onClick.AddListener(OnApplyClicked);
        if (revertButton != null) revertButton.onClick.AddListener(OnRevertClicked);
        if (closeButton != null) closeButton.onClick.AddListener(OnCloseClicked);
    }

    private void Start()
    {
        if (CommanderManager.Instance == null) return;
        CommanderManager.Instance.OnCommanderProgress += OnCommanderProgress;
    }

    protected override void OnDestroy()
    {
        base.OnDestroy();
        if (applyButton != null) applyButton.onClick.RemoveListener(OnApplyClicked);
        if (revertButton != null) revertButton.onClick.RemoveListener(OnRevertClicked);
        if (closeButton != null) closeButton.onClick.RemoveListener(OnCloseClicked);

        if (CommanderManager.Instance != null)
            CommanderManager.Instance.OnCommanderProgress -= OnCommanderProgress;
    }

    private void OnCommanderProgress(
        KingdomCommander commander, CommanderProgressMessage progress)
    {
        if (talents == null || commander == null) return;
        if (commander.Id != kingdomCommanderId) return;
        if (!progress.LeveledUp) return;

        CommanderConfigResponse config = CommanderManager.Instance.Config;
        if (config == null) return;

        talents.TalentPoints +=
            config.TalentPointsPerLevel * (progress.Level - progress.LevelBefore);
        Render();
    }

    public void Show(KingdomCommander commander)
    {
        if (commander == null) return;

        if (kingdomCommanderId != commander.Id)
        {
            talents = null;
            baselineRankByTalentId.Clear();
            Render();
        }

        kingdomCommanderId = commander.Id;
        Refresh().Forget();
        Open();
    }

    public void Invest(string talentId)
    {
        if (isApplying || talents == null || talents.Trees == null) return;

        foreach (TalentTree tree in talents.Trees)
        {
            Talent talent = tree.FindTalent(talentId);
            if (talent == null) continue;
            if (!TalentRules.CanInvest(talents, tree, talent)) return;

            talent.Rank += 1;
            RecountSpent();
            Render();
            return;
        }
    }

    private bool HasUnsavedChanges
    {
        get
        {
            if (talents == null || talents.Trees == null) return false;

            foreach (TalentTree tree in talents.Trees)
            {
                if (tree.Talents == null) continue;
                foreach (Talent talent in tree.Talents)
                {
                    baselineRankByTalentId.TryGetValue(talent.TalentId, out int baseline);
                    if (talent.Rank != baseline) return true;
                }
            }

            return false;
        }
    }

    private void CaptureBaseline()
    {
        baselineRankByTalentId.Clear();
        if (talents == null || talents.Trees == null) return;

        foreach (TalentTree tree in talents.Trees)
        {
            if (tree.Talents == null) continue;
            foreach (Talent talent in tree.Talents)
                baselineRankByTalentId[talent.TalentId] = talent.Rank;
        }
    }

    private void RevertToBaseline()
    {
        if (talents == null || talents.Trees == null) return;

        foreach (TalentTree tree in talents.Trees)
        {
            if (tree.Talents == null) continue;
            foreach (Talent talent in tree.Talents)
                if (baselineRankByTalentId.TryGetValue(talent.TalentId, out int baseline))
                    talent.Rank = baseline;
        }

        RecountSpent();
        Render();
    }

    private void RecountSpent()
    {
        if (talents == null || talents.Trees == null) return;

        int spentPoints = 0;
        foreach (TalentTree tree in talents.Trees)
        {
            int spentInTree = 0;
            if (tree.Talents != null)
                foreach (Talent talent in tree.Talents) spentInTree += talent.Rank;

            tree.SpentInTree = spentInTree;
            spentPoints += spentInTree;
        }

        talents.SpentPoints = spentPoints;
    }

    private List<TalentAllocationEntry> BuildAllocation()
    {
        List<TalentAllocationEntry> allocation = new List<TalentAllocationEntry>();
        if (talents == null || talents.Trees == null) return allocation;

        foreach (TalentTree tree in talents.Trees)
        {
            if (tree.Talents == null) continue;
            foreach (Talent talent in tree.Talents)
            {
                if (talent.Rank <= 0) continue;
                allocation.Add(new TalentAllocationEntry
                {
                    TalentId = talent.TalentId,
                    Rank = talent.Rank,
                });
            }
        }

        return allocation;
    }

    private async UniTask Refresh()
    {
        if (string.IsNullOrEmpty(kingdomCommanderId)) return;

        talents = await CommanderManager.Instance.FetchCommanderTalents(kingdomCommanderId);
        CaptureBaseline();
        Render();
    }

    private async UniTask ApplyAsync()
    {
        if (isApplying || string.IsNullOrEmpty(kingdomCommanderId)) return;
        if (!HasUnsavedChanges) return;

        isApplying = true;
        Render();

        try
        {
            CommanderTalentsResponse applied =
                await CommanderManager.Instance.ApplyTalentAllocation(
                    kingdomCommanderId, BuildAllocation());

            if (applied == null)
            {
                await Refresh();
                return;
            }

            talents = applied;
            CaptureBaseline();
            CommanderManager.Instance.FetchKingdomCommanders().Forget();
        }
        finally
        {
            isApplying = false;
            Render();
        }
    }

    private void OnApplyClicked()
    {
        ApplyAsync().Forget();
    }

    private void OnRevertClicked()
    {
        if (isApplying) return;
        RevertToBaseline();
    }

    private void OnCloseClicked()
    {
        Close();
    }

    private void Render()
    {
        bool isDirty = talents != null && HasUnsavedChanges;
        if (applyButton != null) applyButton.interactable = isDirty && !isApplying;
        if (revertButton != null) revertButton.interactable = isDirty && !isApplying;

        if (talents == null) return;

        if (remainingPointsLabel != null)
            remainingPointsLabel.text = $"Available points: {talents.RemainingPoints}";

        if (talents.Trees == null || talentTreePrefab == null || talentGroupContainer == null)
            return;

        foreach (TalentTree tree in talents.Trees)
        {
            TalentTreeUI treeUI = TreeAt(tree);
            if (treeUI == null) continue;

            treeUI.transform.SetAsLastSibling();
            treeUI.Bind(talents, tree, talentDetailPrefab, this);
        }

        PruneTrees();

        RectTransform containerRect = talentGroupContainer as RectTransform;
        if (containerRect != null)
            LayoutRebuilder.ForceRebuildLayoutImmediate(containerRect);
    }

    private TalentTreeUI TreeAt(TalentTree tree)
    {
        if (treesByTreeId.TryGetValue(tree.TreeId, out TalentTreeUI cached))
            return cached;

        GameObject treeObject = Instantiate(talentTreePrefab, talentGroupContainer);

        TalentTreeUI treeUI = treeObject.GetComponent<TalentTreeUI>();
        if (treeUI == null)
        {
            Debug.LogError($"[CommanderTalentsMenu] {talentTreePrefab.name} has no TalentTreeUI component.");
            Destroy(treeObject);
            return null;
        }

        treesByTreeId[tree.TreeId] = treeUI;
        return treeUI;
    }

    private void PruneTrees()
    {
        staleTreeIds.Clear();

        foreach (KeyValuePair<string, TalentTreeUI> entry in treesByTreeId)
            if (talents.FindTree(entry.Key) == null) staleTreeIds.Add(entry.Key);

        foreach (string treeId in staleTreeIds)
        {
            TalentTreeUI stale = treesByTreeId[treeId];
            if (stale != null) Destroy(stale.gameObject);
            treesByTreeId.Remove(treeId);
        }
    }
}
