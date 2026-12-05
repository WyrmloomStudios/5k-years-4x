using UnityEngine;

[RequireComponent(typeof(MeshFilter), typeof(MeshRenderer))]
public class GroundChunk : MonoBehaviour
{
    public Vector2Int Coord { get; private set; }

    public void Activate(Vector2Int coord, Vector3 centerWorld, float size)
    {
        Coord = coord;
        var t = transform;
        t.localScale = new Vector3(size, 1f, size);
        t.position = centerWorld;
        gameObject.name = $"GroundChunk {coord.x},{coord.y}";
        if (!gameObject.activeSelf) gameObject.SetActive(true);
    }

    public void Deactivate()
    {
        if (gameObject.activeSelf) gameObject.SetActive(false);
    }
}
