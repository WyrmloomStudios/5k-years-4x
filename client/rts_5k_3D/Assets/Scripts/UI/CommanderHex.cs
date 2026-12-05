using UnityEngine;
using UnityEngine.UI;
using System.Collections.Generic;
using TMPro;

public class CommanderHex : MonoBehaviour
{
    [SerializeField] private Image CommanderIconSlot;
    [SerializeField] private Image Background;

    public CommanderDetailPage CommanderDetailPage;
    public Commander Commander;
    public Sprite LockedHexSprite;
    public Sprite HexSprite;
    public Sprite BackgroundSprite;
    public Sprite NativeActiveSprite;
    public Sprite NativePassiveSprite;

    private void Start()
    {
        GetComponent<Button>().onClick.AddListener(OnClick);
    }

    public void SetCommander(Commander commander)
    {
        Commander = commander;
        Color rarityColor = UIUtils.GetRarityColor(Commander.Rarity);
        Background.color = rarityColor;
        UpdateDisplay();
    }

    public void OnClick()
    {
        CommanderDetailPage.SelectHex(this);
    }

    public CommanderDetailPageData BuildDetailPageData()
    {
        if (Commander == null) return null;

        return new CommanderDetailPageData(Commander) {
            BackgroundSprite = BackgroundSprite,
            HexSprite = HexSprite,
            LockedHexSprite = LockedHexSprite,
            NativeActiveSprite = NativeActiveSprite,
            NativePassiveSprite = NativePassiveSprite,
        };
    }

    public void UpdateDisplay()
    {
        if (Commander is KingdomCommander) {
            CommanderIconSlot.sprite = HexSprite;
        } else {
            CommanderIconSlot.sprite = LockedHexSprite;
        }

    }
}