using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.SceneManagement;
using System;

public class SceneSwapper : MonoBehaviour
{
    public static SceneSwapper Instance { get; private set; }

    public const string CoreScene = "Core";
    public const string WorldMapScene = "WorldMap";
    public const string KingdomScene = "Kingdom";

    public string CurrentContentScene { get; private set; }
    public static event Action<string> OnContentSceneChanged;
    public bool IsSwapping { get; private set; }

    private void Awake()
    {
        Instance = this;
    }

    private void Start()
    {
        OnContentSceneChanged += BuildingManager.Instance.OnContentSceneChanged;
    }

    public async Task SwapTo(string targetScene)
    {
        if (IsSwapping || targetScene == CurrentContentScene)
            return;

        IsSwapping = true;

        await ScreenFader.Instance.FadeIn();
        await SceneManager.LoadSceneAsync(targetScene, LoadSceneMode.Additive);

        SceneManager.SetActiveScene(SceneManager.GetSceneByName(targetScene));

        if (!string.IsNullOrEmpty(CurrentContentScene))
        {
            Scene old = SceneManager.GetSceneByName(CurrentContentScene);
            if (old.isLoaded)
                await SceneManager.UnloadSceneAsync(old);
        }

        CurrentContentScene = targetScene;

        await ScreenFader.Instance.FadeOut();

        IsSwapping = false;
        OnContentSceneChanged?.Invoke(targetScene);
    }

    public async Task LoadInitialScene(string sceneName)
    {
        Scene existing = SceneManager.GetSceneByName(sceneName);
        if (existing.isLoaded)
        {
            SceneManager.SetActiveScene(existing);
        }
        else
        {
            await SceneManager.LoadSceneAsync(sceneName, LoadSceneMode.Additive);
            SceneManager.SetActiveScene(SceneManager.GetSceneByName(sceneName));
        }

        CurrentContentScene = sceneName;

        OnContentSceneChanged?.Invoke(sceneName);
    }
}