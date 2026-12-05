using UnityEngine;
using TMPro;
using UnityEngine.UI;

public class Mail : MonoBehaviour
{
    [SerializeField] private TextMeshProUGUI actionSubjectText;
    [SerializeField] private TextMeshProUGUI quickDetailText;
    [SerializeField] private TextMeshProUGUI senderText;
    [SerializeField] private TextMeshProUGUI timeText;
    [SerializeField] private Image background;
    [SerializeField] private Color selectedColor = new Color(0.3f, 0.3f, 0.3f, 0.85f);

    private MailPanel mailPanel;
    private MailDto mailDto;
    private Color normalColor;

    public string MailId => mailDto != null ? mailDto.Id : null;

    private void Awake()
    {
        if (background != null) normalColor = background.color;
    }

    public void SetSelected(bool selected)
    {
        if (background != null) background.color = selected ? selectedColor : normalColor;
    }

    public void Start()
    {
        GetComponent<Button>().onClick.AddListener(OnClick);
    }

    public void Init(MailDto mailDto, MailPanel mailPanel)
    {
        this.mailDto = mailDto;
        this.mailPanel = mailPanel;
        actionSubjectText.text = mailDto.Category;
        quickDetailText.text = mailDto.Preview;
        timeText.text = mailDto.CreatedAt.ToString("g");
    }

    public void OnClick()
    {
        if (mailPanel == null || mailDto == null) return;

        mailPanel.SelectMail(mailDto.Id);
    }
}
