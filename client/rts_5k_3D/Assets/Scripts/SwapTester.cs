using UnityEngine;
using UnityEngine.InputSystem;

public class SwapTester : MonoBehaviour
{
    private async void Update()
    {
        var kb = Keyboard.current;
        if (kb == null) return;

        if (kb.cKey.wasPressedThisFrame)
            await SceneSwapper.Instance.SwapTo(SceneSwapper.KingdomScene);

        if (kb.mKey.wasPressedThisFrame)
            await SceneSwapper.Instance.SwapTo(SceneSwapper.WorldMapScene);
    }
}