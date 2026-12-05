using UnityEngine;

public class BuildMenuButton : MonoBehaviour
{
    private KingdomConstructPanel kingdomConstructPanel;

    private void Awake()
    {
        SceneSwapper.OnContentSceneChanged += OnContentSceneChanged;
    }

    private void OnDestroy()
    {
        SceneSwapper.OnContentSceneChanged -= OnContentSceneChanged;
    }

    private void OnContentSceneChanged(string sceneName)
    {
        if (sceneName == "Kingdom")
        {
            gameObject.SetActive(true);
        } else {
            gameObject.SetActive(false);
        }
    }

    public void OnClick()
    {
        EditModeManager.Instance.Toggle();
    }
}