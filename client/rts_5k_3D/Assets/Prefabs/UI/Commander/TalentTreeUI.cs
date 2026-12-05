using System.Collections.Generic;
using TMPro;
using UnityEngine;

public class TalentTreeUI : MonoBehaviour
{
    [SerializeField] private TextMeshProUGUI talentTreeName;
    [SerializeField] private TextMeshProUGUI talentTreeSpent;
    [SerializeField] private GameObject talentDetailGroup;
    [SerializeField] private GameObject talentRowPrefab;

    private readonly List<RectTransform> spawnedRows = new List<RectTransform>();
    private readonly Dictionary<string, TalentDetail> talentsByTalentId =
        new Dictionary<string, TalentDetail>();
    private readonly List<string> staleTalentIds = new List<string>();

    public void Bind(
        CommanderTalentsResponse talents,
        TalentTree tree,
        GameObject talentDetailPrefab,
        CommanderTalentsMenu owner)
    {
        if (talentTreeName != null) talentTreeName.text = tree.Name;
        if (talentTreeSpent != null) talentTreeSpent.text = tree.SpentInTree.ToString();

        if (talentDetailGroup == null || talentDetailPrefab == null) return;

        if (talentRowPrefab == null)
        {
            Debug.LogError($"[TalentTreeUI] {name} has no talent row prefab assigned.");
            return;
        }

        if (tree.Talents == null)
        {
            PruneTalents(tree);
            DeactivateRowsFrom(0);
            return;
        }

        int highestRow = -1;
        foreach (Talent talent in tree.Talents)
            if (talent.GridRow > highestRow) highestRow = talent.GridRow;

        for (int rowIndex = 0; rowIndex <= highestRow; rowIndex++)
        {
            RectTransform row = RowAt(rowIndex);
            if (row != null) row.gameObject.SetActive(true);
        }

        foreach (Talent talent in tree.Talents)
        {
            RectTransform row = RowAt(talent.GridRow);
            if (row == null) continue;

            TalentDetail detail = TalentAt(talent, talentDetailPrefab, row);
            if (detail == null) continue;

            if (detail.transform.parent != row) detail.transform.SetParent(row, false);
            detail.transform.SetAsLastSibling();
            detail.Bind(talents, tree, talent, owner);
        }

        PruneTalents(tree);
        DeactivateRowsFrom(highestRow + 1);
    }

    private RectTransform RowAt(int rowIndex)
    {
        if (rowIndex < 0) return null;

        while (spawnedRows.Count <= rowIndex)
        {
            GameObject rowObject =
                Instantiate(talentRowPrefab, talentDetailGroup.transform);
            rowObject.name = $"TalentRow {spawnedRows.Count}";
            spawnedRows.Add(rowObject.transform as RectTransform);
        }

        return spawnedRows[rowIndex];
    }

    private TalentDetail TalentAt(
        Talent talent,
        GameObject talentDetailPrefab,
        RectTransform row)
    {
        if (talentsByTalentId.TryGetValue(talent.TalentId, out TalentDetail cached))
            return cached;

        GameObject talentObject = Instantiate(talentDetailPrefab, row);

        TalentDetail detail = talentObject.GetComponent<TalentDetail>();
        if (detail == null)
        {
            Debug.LogError($"[TalentTreeUI] {talentDetailPrefab.name} has no TalentDetail component.");
            Destroy(talentObject);
            return null;
        }

        talentsByTalentId[talent.TalentId] = detail;
        return detail;
    }

    private void PruneTalents(TalentTree tree)
    {
        staleTalentIds.Clear();

        foreach (KeyValuePair<string, TalentDetail> entry in talentsByTalentId)
            if (tree.FindTalent(entry.Key) == null) staleTalentIds.Add(entry.Key);

        foreach (string talentId in staleTalentIds)
        {
            TalentDetail stale = talentsByTalentId[talentId];
            if (stale != null) Destroy(stale.gameObject);
            talentsByTalentId.Remove(talentId);
        }
    }

    private void DeactivateRowsFrom(int firstUnusedRow)
    {
        for (int rowIndex = firstUnusedRow; rowIndex < spawnedRows.Count; rowIndex++)
            if (spawnedRows[rowIndex] != null)
                spawnedRows[rowIndex].gameObject.SetActive(false);
    }
}
