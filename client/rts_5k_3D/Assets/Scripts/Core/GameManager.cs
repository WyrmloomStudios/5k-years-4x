using UnityEngine;

public class GameManager : MonoBehaviour
{
    public static GameManager Instance { get; private set; }

    public bool HasOwnedKingdom { get; private set; }

    private Vector3 ownedKingdomPosition;
    public Vector3 OwnedKingdomPosition
    {
        get => ownedKingdomPosition;
        set
        {
            ownedKingdomPosition = value;
            HasOwnedKingdom = true;
        }
    }

    private void Awake()
    {
        if (Instance != null && Instance != this)
        {
            Destroy(gameObject);
            return;
        }
        Instance = this;
    }
}
