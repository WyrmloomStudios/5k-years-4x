using UnityEngine;
using UnityEngine.SceneManagement;
using Cysharp.Threading.Tasks;


public class GameBootstrapper : MonoBehaviour
{
    [Tooltip("Which content scene to load on startup.")]
    [SerializeField] private string startingScene = SceneSwapper.WorldMapScene;

    private static readonly string[] ContentScenes =
    {
        SceneSwapper.WorldMapScene,
        SceneSwapper.KingdomScene,
    };

    private async void Start()
    {
        await AuthManager.WhenSessionReady();

        string target = startingScene;
        foreach (var sceneName in ContentScenes)
        {
            if (SceneManager.GetSceneByName(sceneName).isLoaded)
            {
                target = sceneName;
                break;
            }
        }

        if (LoadingManager.Instance != null)
        {
            var steps = LoadingManager.Instance.Discover();
            steps.Add(new AllianceLoadable());
            steps.Add(new SceneLoadLoadable(target));
            await LoadingManager.Instance.Run(steps);
        }
        else
        {
            await SceneSwapper.Instance.LoadInitialScene(target);
        }

        Debug.Log($"[Bootstrapper] Started in scene: {target}");
    }
}