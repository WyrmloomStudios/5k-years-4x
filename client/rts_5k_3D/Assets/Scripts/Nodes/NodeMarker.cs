using System;
using System.Collections.Generic;
using TMPro;
using UnityEngine;
using UnityEngine.AddressableAssets;
using UnityEngine.ResourceManagement.AsyncOperations;
using UnityEngine.UI;

public class NodeMarker : MonoBehaviour
{
    public string NodeId { get; private set; }
    public float MapX { get; private set; }
    public float MapY { get; private set; }
    public const string WildCategory = "wild";

    public NodeData Data { get; private set; }
    public bool IsWild => Data != null && Data.category == WildCategory;

    [Header("Worldspace Canvas")]
    [SerializeField] private Image resourceIconImage;
    [SerializeField] private TextMeshProUGUI tierText;

    private static readonly Dictionary<string, string> ResourceIconKeys = new Dictionary<string, string>
    {
        { "food", "icons/resources/food" },
        { "wood", "icons/resources/wood" },
        { "stone", "icons/resources/stone" },
        { "iron", "icons/resources/iron" },
        { "gold", "icons/resources/gold" },
    };

    private AsyncOperationHandle<Sprite> resourceIconHandle;

    public void Init(NodeData data)
    {
        Data = data;
        NodeId = data.id;
        MapX = data.mapX;
        MapY = data.mapY;
        gameObject.name = $"Node {data.subtype} T{data.tier} {data.id}";

        if (tierText != null)
        {
            tierText.text = $"{data.tier}";
        }

        LoadResourceIcon(IconKeyFor(data));
    }

    private static string IconKeyFor(NodeData data)
    {
        if (data?.data == null) return null;
        if (data.category == WildCategory)
        {
            WildYieldData[] yields = data.data.yields;
            return yields != null && yields.Length > 0 ? yields[0].iconKey : null;
        }
        return data.data.resourceKey != null && ResourceIconKeys.TryGetValue(data.data.resourceKey, out string iconKey) ? iconKey : null;
    }

    public event System.Action<NodeResourceData> DataChanged;

    public event System.Action OccupancyChanged;

    public void ApplyData(NodeResourceData data)
    {
        if (Data == null || data == null) return;
        Data.data = data;
        DataChanged?.Invoke(data);
    }

    public void SetOccupant(
        string occupiedByMarchId,
        string occupantKingdomId,
        string occupantKingdomName,
        string occupantPlayerName)
    {
        if (Data == null) return;
        Data.occupiedByMarchId = occupiedByMarchId;
        Data.occupantKingdomId = occupantKingdomId;
        Data.occupantKingdomName = occupantKingdomName;
        Data.occupantPlayerName = occupantPlayerName;
        OccupancyChanged?.Invoke();
    }

    private void LoadResourceIcon(string iconKey)
    {
        if (resourceIconImage == null) return;

        if (string.IsNullOrEmpty(iconKey))
        {
            resourceIconImage.enabled = false;
            return;
        }

        if (resourceIconHandle.IsValid()) Addressables.Release(resourceIconHandle);

        resourceIconHandle = Addressables.LoadAssetAsync<Sprite>(iconKey);
        resourceIconHandle.Completed += handle =>
        {
            if (this == null || resourceIconImage == null) return;

            if (handle.Status == AsyncOperationStatus.Succeeded)
            {
                resourceIconImage.sprite = handle.Result;
                resourceIconImage.enabled = true;
            }
            else
            {
                Debug.LogError($"[NodeMarker] Failed to load resource icon for key: {iconKey}");
                resourceIconImage.enabled = false;
            }
        };
    }

    private void OnDestroy()
    {
        if (resourceIconHandle.IsValid()) Addressables.Release(resourceIconHandle);
    }
}

[Serializable]
public class NodeData
{
    public string id;
    public string category;
    public string subtype;
    public int tier;
    public string status;
    public float mapX;
    public float mapY;
    public float radius;
    public string occupiedByMarchId;
    public string occupantKingdomId;
    public string occupantKingdomName;
    public string occupantPlayerName;
    public NodeResourceData data;
    public string name;
    public string description;
    public string modelKey;
}

[Serializable]
public class NodeResourceData
{
    public string resourceKey;
    public float totalAmount;
    public float remainingAmount;
    public float gatherRate;
    public string skill;
    public string verb;
    public float gatherSeconds;
    public int charges;
    public int remainingCharges;
    public WildYieldData[] yields;
    public WildRequirementData requires;
}

[Serializable]
public class WildRequirementData
{
    public string building;
    public int level;
    public string label;

    public bool IsMet()
    {
        if (string.IsNullOrEmpty(building)) return true;
        return BuildingManager.Instance != null && BuildingManager.Instance.GetHighestLevel(building) >= level;
    }

    public string Text => $"Needs {(string.IsNullOrEmpty(label) ? building : label)} {level}";
}

[Serializable]
public class WildYieldData
{
    public string itemKey;
    public float weight;
    public string iconKey;
}

[Serializable]
public class WildGatheredMessage
{
    public string marchId;
    public string nodeId;
    public string itemId;
    public string itemKey;
    public string name;
    public string iconKey;
    public string rarity;
    public int quantity;
    public int remainingCharges;
}

[Serializable]
public class NodesResponse
{
    public NodeData[] nodes;
}
