using UnityEngine;
using System;
using UnityEngine.EventSystems;

[RequireComponent(typeof(BoxCollider))]
public class KingdomMarker : MonoBehaviour
{
    [Header("References")]
    [SerializeField] private MeshRenderer castleRenderer;
    [SerializeField] private Transform castleAnchor;
    [SerializeField] private CastleVisualCatalog castleVisuals;
    [SerializeField] private KingdomNameplate nameplate;

    public string KingdomId { get; private set; }
    public string PlayerId { get; private set; }
    public bool IsOwnKingdom { get; private set; }
    public KingdomData Data { get; private set; }

    public event Action<KingdomMarker> PowerChanged;

    private GameObject castleVisual;
    private CastleTierVisual shownCastleTier;

    public void Init(KingdomData data, bool isOwn)
    {
        Data = data;
        KingdomId = data.id;
        PlayerId = data.playerId;
        IsOwnKingdom = isOwn;

        RefreshNameplate();
        RefreshCastleVisual();
    }

    public void SetCastleLevel(int castleLevel)
    {
        if (Data == null) return;

        Data.castleLevel = castleLevel;
        RefreshCastleVisual();
        RefreshNameplate();
    }

    private void RefreshCastleVisual()
    {
        CastleTierVisual tier = castleVisuals != null ? castleVisuals.TierFor(Data.castleLevel) : null;
        if (tier == null || tier.prefab == null)
        {
            ClearCastleVisual();
            return;
        }
        if (tier == shownCastleTier && castleVisual != null) return;

        ClearCastleVisual();
        Transform parent = castleAnchor != null ? castleAnchor : transform;
        castleVisual = Instantiate(tier.prefab, parent);
        castleVisual.transform.localPosition = Vector3.zero;
        castleVisual.transform.localRotation = Quaternion.identity;
        castleVisual.transform.localScale = Vector3.one;
        FitToFootprint(castleVisual, castleVisuals.FootprintSize);
        shownCastleTier = tier;
        if (castleRenderer != null) castleRenderer.gameObject.SetActive(false);
    }

    private void ClearCastleVisual()
    {
        if (castleVisual != null) Destroy(castleVisual);
        castleVisual = null;
        shownCastleTier = null;
        if (castleRenderer != null) castleRenderer.gameObject.SetActive(true);
    }

    private static void FitToFootprint(GameObject visual, float footprintSize)
    {
        Renderer[] renderers = visual.GetComponentsInChildren<Renderer>();
        if (renderers.Length == 0) return;
        Bounds bounds = renderers[0].bounds;
        foreach (Renderer visualRenderer in renderers) bounds.Encapsulate(visualRenderer.bounds);
        float widest = Mathf.Max(bounds.size.x, bounds.size.z);
        if (widest <= 0f) return;
        visual.transform.localScale = Vector3.one * (footprintSize / widest);
    }

    public void SetAllianceTag(string allianceTag)
    {
        if (Data == null) return;

        Data.allianceTag = allianceTag;
        RefreshNameplate();
    }

    private void RefreshNameplate()
    {
        RefreshStanceRing();
        if (nameplate == null || Data == null) return;
        nameplate.Show(Data.playerUsername, Data.allianceTag, Data.castleLevel, IsOwnKingdom);
    }

    public void SetPower(long totalPower)
    {
        if (Data != null) Data.totalPower = totalPower;
        PowerChanged?.Invoke(this);
    }

    private SelectionRing stanceRing;

    private void RefreshStanceRing()
    {
        if (stanceRing == null) stanceRing = GetComponent<SelectionRing>();
        if (stanceRing == null) return;
        bool friendly = IsOwnKingdom || SelectionRing.IsOwnAllianceTag(Data?.allianceTag);
        stanceRing.SetStance(SelectionRing.StanceFor(friendly));
    }

    private void OnMouseUpAsButton()
    {
        if (SelectionManager.IsPointerOverUI()) return;
        SelectionManager.Instance.Select(GetComponent<Selectable>());
    }
}

[Serializable]
public class KingdomData
{
    public string id;
    public string playerId;
    public string playerUsername;
    public string allianceTag;
    public string name;
    public Faction faction;
    public int mapX;
    public int mapY;
    public long food;
    public long wood;
    public long stone;
    public long gold;
    public long totalPower;
    public int kills;
    public int deaths;
    public int playerLevel;
    public int castleLevel = 1;
}

[Serializable]
public class KingdomsResponse
{
    public KingdomData[] kingdoms;
}