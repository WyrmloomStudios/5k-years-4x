using UnityEngine;

public class WorldSpaceUIScaler : MonoBehaviour {
    [Tooltip("The desired height of the UI on the screen (0.1 is 10% of screen height)")]
    [SerializeField] private float screenPercent = 0.09f; 
    
    private Camera mainCam;

    void Start() {
        mainCam = Camera.main;
    }

    void LateUpdate() {
        if (mainCam == null) return;

        float h;
        if (mainCam.orthographic) {
            h = mainCam.orthographicSize * 2f;
        } else {
            float distance = Vector3.Dot(transform.position - mainCam.transform.position, mainCam.transform.forward);
            h = 2.0f * distance * Mathf.Tan(mainCam.fieldOfView * 0.5f * Mathf.Deg2Rad);
        }

        float finalScale = h * screenPercent;
        transform.localScale = new Vector3(finalScale, finalScale, finalScale);
    }
}