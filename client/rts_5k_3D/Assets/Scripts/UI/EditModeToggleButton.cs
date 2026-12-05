using UnityEngine;
using UnityEngine.UI;

public class EditModeToggleButton : MonoBehaviour
{
    private void Awake()
    {
        GetComponent<Button>().onClick.AddListener(ToggleEditMode);
    }

    private void ToggleEditMode()
    {
        EditModeManager.Instance.Toggle();
    }
}