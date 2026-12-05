using UnityEngine;
using TMPro;

public class MainSceneSwitchButton : MonoBehaviour
{
    [Tooltip("How close (world units) the camera must be to the citadel-centered position for the press to swap scenes instead of recentering.")]
    [SerializeField] private float centerTolerance = 2f;

    private void OnEnable()
    {
        SceneSwapper.OnContentSceneChanged += UpdateLabel;
        UpdateLabel(SceneSwapper.Instance != null ? SceneSwapper.Instance.CurrentContentScene : null);
    }

    private void OnDisable()
    {
        SceneSwapper.OnContentSceneChanged -= UpdateLabel;
    }

    private void UpdateLabel(string sceneName)
    {
        var label = GetComponentInChildren<TextMeshProUGUI>();
        if (label == null) return;
        label.text = sceneName == SceneSwapper.KingdomScene ? "World Map" : "Kingdom";
    }

    public async void OnClick()
    {
        if (SceneSwapper.Instance.IsSwapping) return;

        if (SceneSwapper.Instance.CurrentContentScene == SceneSwapper.WorldMapScene)
        {
            if (MapCameraController.Instance != null
                && GameManager.Instance != null
                && GameManager.Instance.HasOwnedKingdom)
            {
                Vector3 citadelPosition = GameManager.Instance.OwnedKingdomPosition;
                if (!MapCameraController.Instance.IsCenteredOn(citadelPosition, centerTolerance))
                {
                    MapCameraController.Instance.SnapCameraTo(citadelPosition);
                    return;
                }
            }

            await SceneSwapper.Instance.SwapTo(SceneSwapper.KingdomScene);
        }
        else if (SceneSwapper.Instance.CurrentContentScene == SceneSwapper.KingdomScene)
        {
            await SceneSwapper.Instance.SwapTo(SceneSwapper.WorldMapScene);

            if (MapCameraController.Instance == null)
            {
                Debug.LogError("[MainSceneSwitchButton] No MapCameraController after loading WorldMap");
                return;
            }
            if (GameManager.Instance == null)
            {
                Debug.LogError("[MainSceneSwitchButton] GameManager is null");
                return;
            }

            if (!GameManager.Instance.HasOwnedKingdom) return;

            MapCameraController.Instance.SnapCameraTo(GameManager.Instance.OwnedKingdomPosition);
        }
    }
}