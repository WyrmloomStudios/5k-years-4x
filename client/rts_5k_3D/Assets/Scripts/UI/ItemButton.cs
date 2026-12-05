using UnityEngine;
using UnityEngine.UI;
using UnityEngine.AddressableAssets;
using UnityEngine.ResourceManagement.AsyncOperations;
using TMPro;

public abstract class ItemButton : MonoBehaviour
{
    [SerializeField] private Image iconImage;
    [SerializeField] private TextMeshProUGUI amountText;
    [SerializeField] private GameObject amountTextContainer;
    [SerializeField] private TextMeshProUGUI quantityText;
    [SerializeField] private Image backgroundImage;

    private InventoryItem item;
    private AsyncOperationHandle<Sprite> iconHandle;

    protected virtual void Awake()
    {
        GetComponent<Button>().onClick.AddListener(OnClick);
    }

    public void SetItem(InventoryItem item)
    {
        this.item = item;
        quantityText.text = UIUtils.FormatNumberComma(item.GetQuantity());
        UIUtils.ApplyRarityBackground(backgroundImage, item.GetRarity());
        LoadIcon(item.GetIconKey());

        if (item.GetAmount() > 0)
        {
            amountTextContainer.SetActive(true);
            amountText.text = UIUtils.FormatNumberCompact(item.GetAmount());
        }
        else
        {
            amountTextContainer.SetActive(false);
        }
    }

    public InventoryItem GetItem()
    {
        return item;
    }

    private void LoadIcon(string iconKey)
    {
        ReleaseIcon();
        iconImage.sprite = null;
        if (string.IsNullOrEmpty(iconKey)) return;

        iconHandle = Addressables.LoadAssetAsync<Sprite>(iconKey);
        iconHandle.Completed += handle =>
        {
            if (handle.Status == AsyncOperationStatus.Succeeded)
            {
                iconImage.sprite = handle.Result;
            }
        };
    }

    private void ReleaseIcon()
    {
        if (iconHandle.IsValid())
        {
            Addressables.Release(iconHandle);
            iconHandle = default;
        }
    }

    protected abstract void OnClick();

    protected virtual void OnDisable()
    {
        ReleaseIcon();
    }
}
