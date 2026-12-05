using System;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class InventoryTile : MonoBehaviour
{
    [SerializeField] private Button button;
    [SerializeField] private Image background;
    [SerializeField] private Image icon;
    [SerializeField] private TextMeshProUGUI packLabel;
    [SerializeField] private TextMeshProUGUI countLabel;
    [SerializeField] private GameObject selectedFrame;

    private InventoryItem item;
    private Action<InventoryItem> clicked;
    private string loadedIconKey;

    public InventoryItem Item => item;

    private void Awake()
    {
        button.onClick.AddListener(() => clicked?.Invoke(item));
    }

    public void Bind(InventoryItem boundItem, Action<InventoryItem> onClicked)
    {
        item = boundItem;
        clicked = onClicked;
        UIUtils.ApplyRarityBackground(background, boundItem.GetRarity());
        string pack = boundItem.GetPackLabel();
        packLabel.gameObject.SetActive(!string.IsNullOrEmpty(pack));
        packLabel.text = pack;
        countLabel.text = UIUtils.FormatNumberCompact(boundItem.GetQuantity());
        LoadIcon(boundItem.GetIconKey());
    }

    public void SetSelected(bool selected)
    {
        selectedFrame.SetActive(selected);
    }

    private void LoadIcon(string iconKey)
    {
        if (iconKey == loadedIconKey && icon.sprite != null) return;
        loadedIconKey = iconKey;
        AddressableLoader loader = AddressableLoader.For(gameObject);
        loader.Release("icon");
        icon.sprite = null;
        icon.enabled = false;
        if (string.IsNullOrEmpty(iconKey)) return;
        loader.LoadSprite(iconKey, sprite =>
        {
            if (this == null || loadedIconKey != iconKey) return;
            icon.sprite = sprite;
            icon.enabled = sprite != null;
        }, "icon");
    }
}
