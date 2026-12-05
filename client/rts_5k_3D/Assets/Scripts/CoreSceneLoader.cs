using UnityEngine;
using UnityEngine.SceneManagement;

public class CoreSceneLoader : MonoBehaviour
{
    private void Awake()
    {
        Scene core = SceneManager.GetSceneByName(SceneSwapper.CoreScene);
        if (!core.isLoaded)
        {
            SceneManager.LoadScene(SceneSwapper.CoreScene, LoadSceneMode.Additive);
            Debug.Log("[CoreSceneLoader] Core wasn't loaded — loading it now (editor convenience).");
        }
    }
}