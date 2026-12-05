using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;

public class CloseOnPointerOutside : MonoBehaviour
{
    [Tooltip("Anything under this transform counts as inside. Defaults to this object.")]
    [SerializeField] private Transform insideRoot;

    private static readonly List<RaycastResult> raycastResults = new();
    private int enabledFrame;

    private void OnEnable()
    {
        enabledFrame = Time.frameCount;
    }

    private void Update()
    {
        if (Time.frameCount == enabledFrame) return;
        if (!UIUtils.PointerPressedThisFrame()) return;
        if (PointerIsInside()) return;

        gameObject.SetActive(false);
    }

    private bool PointerIsInside()
    {
        if (EventSystem.current == null) return false;

        PointerEventData pointerData = new PointerEventData(EventSystem.current)
        {
            position = UIUtils.GetPointerPosition(),
        };

        raycastResults.Clear();
        EventSystem.current.RaycastAll(pointerData, raycastResults);

        Transform root = insideRoot != null ? insideRoot : transform;
        foreach (RaycastResult result in raycastResults)
        {
            if (result.gameObject.transform.IsChildOf(root)) return true;
        }

        return false;
    }
}
