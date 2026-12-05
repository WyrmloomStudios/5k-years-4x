using System;
using UnityEngine;
using UnityEngine.UI;

public class PageNavigator : MonoBehaviour
{
    [Serializable]
    public class Page
    {
        [Tooltip("Optional name for code-driven navigation. Defaults to the root object's name.")]
        public string id;
        public GameObject root;
        [Tooltip("Lives on the home page, so it deactivates with it.")]
        public Button openButton;
    }

    [Header("Home")]
    [SerializeField] private GameObject homePage;
    [Tooltip("Buttons that return to the home page. Either one shared button living outside "
             + "every page, or a back button on each page.")]
    [SerializeField] private Button[] homeButtons;

    [Tooltip("Off when something else decides the starting page, like AlliancePage picking "
             + "between the branch and active pages.")]
    [SerializeField] private bool showHomeOnEnable = true;

    [Header("Pages")]
    [SerializeField] private Page[] pages;

    public const string HomePageId = "home";

    public GameObject CurrentPage { get; private set; }
    public string CurrentPageId { get; private set; }
    public bool IsOnHome => CurrentPage == homePage;

    public event Action<string> PageChanged;

    private void Awake()
    {
        if (homePage == null)
            Debug.LogError($"[PageNavigator] {name} has no home page assigned.");

        foreach (Button button in homeButtons)
        {
            if (button != null) button.onClick.AddListener(ShowHome);
        }

        foreach (Page page in pages)
        {
            if (page == null || page.root == null || page.openButton == null) continue;

            GameObject target = page.root;
            string targetId = IdOf(page);
            page.openButton.onClick.AddListener(() => Show(target, targetId));
        }
    }

    private void OnEnable()
    {
        if (showHomeOnEnable) ShowHome();
    }

    public void ShowHome()
    {
        Show(homePage, HomePageId);
    }

    public bool ShowPage(string id)
    {
        if (string.Equals(id, HomePageId, StringComparison.OrdinalIgnoreCase))
        {
            ShowHome();
            return true;
        }

        foreach (Page page in pages)
        {
            if (page == null || page.root == null) continue;
            if (!string.Equals(IdOf(page), id, StringComparison.OrdinalIgnoreCase)) continue;

            Show(page.root, IdOf(page));
            return true;
        }

        Debug.LogWarning($"[PageNavigator] {name} has no page named '{id}'.");
        return false;
    }

    private void Show(GameObject page, string id)
    {
        if (page == null) return;

        if (homePage != null) homePage.SetActive(homePage == page);

        foreach (Page entry in pages)
        {
            if (entry?.root == null || entry.root == homePage) continue;

            entry.root.SetActive(entry.root == page);
        }

        bool isHome = page == homePage;
        foreach (Button button in homeButtons)
        {
            if (button != null) button.gameObject.SetActive(!isHome);
        }

        CurrentPage = page;
        CurrentPageId = id;
        PageChanged?.Invoke(id);
    }

    private static string IdOf(Page page)
    {
        return string.IsNullOrEmpty(page.id) ? page.root.name : page.id;
    }
}
