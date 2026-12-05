using UnityEngine;

public class StarGroup : MonoBehaviour
{
    [SerializeField] private GameObject starPrefab;

    [Tooltip("Per-star size in px. Leave at zero to keep whatever size the prefab ships with.")]
    [SerializeField] private Vector2 starSize = Vector2.zero;

    public void SetStars(int filledPieces, int maxStars, int piecesPerStar)
    {
        for (int i = transform.childCount - 1; i >= 0; i--)
        {
            Transform child = transform.GetChild(i);
            child.SetParent(null, false);
            Destroy(child.gameObject);
        }

        if (maxStars <= 0 || piecesPerStar <= 0)
        {
            Debug.LogWarning($"[StarGroup] Bad star grid ({maxStars} stars, {piecesPerStar} pieces) on {name}, skipping build.");
            return;
        }

        for (int i = 0; i < maxStars; i++)
        {
            GameObject starObject = Instantiate(starPrefab, transform);
            CommanderStarUI starUI = starObject.GetComponent<CommanderStarUI>();

            if (starSize.x > 0f && starSize.y > 0f) starUI.SetSize(starSize);

            int piecesIntoThisStar = filledPieces - i * piecesPerStar;
            starUI.SetFill(Mathf.Clamp(piecesIntoThisStar, 0, piecesPerStar) / (float)piecesPerStar);
        }
    }
}
