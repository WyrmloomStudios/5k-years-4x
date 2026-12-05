using System.Collections.Generic;
using UnityEngine;

public class WaypointRoute : MonoBehaviour
{
    [SerializeField] private int villagers = 1;
    [SerializeField] private bool pingPong;
    [SerializeField] private bool randomOrder;
    [SerializeField] private Vector2 pauseSeconds = new Vector2(1f, 3f);
    [SerializeField] private Color flagColor = new Color(0.95f, 0.75f, 0.2f);
    [SerializeField] private float flagHeight = 1.6f;

    public int Villagers => Mathf.Max(0, villagers);
    public bool PingPong => pingPong;
    public bool RandomOrder => randomOrder;
    public Vector2 PauseSeconds => pauseSeconds;

    public GameObject[] Points
    {
        get
        {
            List<GameObject> points = new List<GameObject>(transform.childCount);
            foreach (Transform child in transform)
                if (child.gameObject.activeInHierarchy) points.Add(child.gameObject);
            return points.ToArray();
        }
    }

    private void OnDrawGizmos()
    {
        GameObject[] points = Points;
        Gizmos.color = flagColor;
        for (int index = 0; index < points.Length; index++)
        {
            Vector3 foot = points[index].transform.position;
            Vector3 top = foot + Vector3.up * flagHeight;
            Gizmos.DrawLine(foot, top);
            Vector3 flagTip = top + Vector3.right * 0.5f + Vector3.down * 0.2f;
            Vector3 flagBase = top + Vector3.down * 0.4f;
            Gizmos.DrawLine(top, flagTip);
            Gizmos.DrawLine(flagTip, flagBase);
            Gizmos.DrawSphere(foot, 0.12f);
            if (index + 1 < points.Length) DrawLeg(foot, points[index + 1].transform.position);
        }
        if (!pingPong && points.Length > 2) DrawLeg(points[points.Length - 1].transform.position, points[0].transform.position);
    }

    private static void DrawLeg(Vector3 from, Vector3 to)
    {
        Gizmos.DrawLine(from, to);
        Vector3 direction = (to - from).normalized;
        if (direction.sqrMagnitude < 0.001f) return;
        Vector3 mid = (from + to) * 0.5f;
        Vector3 side = Vector3.Cross(Vector3.up, direction) * 0.25f;
        Gizmos.DrawLine(mid, mid - direction * 0.5f + side);
        Gizmos.DrawLine(mid, mid - direction * 0.5f - side);
    }
}
