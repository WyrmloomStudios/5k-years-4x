using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class NpcInfoPanel : MonoBehaviour
{
    [SerializeField] private Canvas canvas;
    [SerializeField] private Image portraitImage;
    [SerializeField] private Image classificationImage;
    [SerializeField] private TextMeshProUGUI nameText;
    [SerializeField] private TextMeshProUGUI levelText;
    [SerializeField] private TextMeshProUGUI coordsText;
    [SerializeField] private TextMeshProUGUI powerText;
    [SerializeField] private Button attackButton;
    [SerializeField] private GameObject confirmUIPrefab;

    private NpcMarker npc;

    private void Awake()
    {
        if (canvas != null && canvas.worldCamera == null) canvas.worldCamera = Camera.main;
        attackButton.onClick.AddListener(OnAttackClicked);
    }

    public void Show(NpcMarker shownNpc)
    {
        npc = shownNpc;
        gameObject.SetActive(true);
        if (canvas != null && canvas.worldCamera == null) canvas.worldCamera = Camera.main;

        nameText.text = shownNpc.Name ?? "";
        levelText.text = $"Lv. {shownNpc.Level}";
        classificationImage.color = UIUtils.GetNpcClassificationColor(shownNpc.Classification);
        coordsText.text = $"X: {shownNpc.WorldX}  Y: {shownNpc.WorldZ}";
        powerText.text = TotalPower(shownNpc.troops).ToString("N0");
        portraitImage.sprite = shownNpc.marchPortrait;
        portraitImage.enabled = shownNpc.marchPortrait != null;
    }

    public void Hide()
    {
        npc = null;
        gameObject.SetActive(false);
    }

    private void OnAttackClicked()
    {
        if (npc == null || confirmUIPrefab == null) return;
        GameObject mainCanvas = GameObject.FindWithTag("MainCanvas");
        if (mainCanvas == null) return;

        GameObject confirmUI = Instantiate(confirmUIPrefab, mainCanvas.transform);
        MarchGestureHandler.DropTarget drop = new MarchGestureHandler.DropTarget { NpcId = npc.NpcId };
        confirmUI.GetComponent<MarchConfirmUI>().Init(
            npc.transform.position,
            drop,
            () => Destroy(confirmUI),
            () => Destroy(confirmUI),
            TroopManager.Instance.GetTroops());
        Hide();
    }

    private static int TotalPower(Troop[] troops)
    {
        int total = 0;
        if (troops == null) return total;
        foreach (Troop troop in troops) total += troop.TotalPower;
        return total;
    }
}
