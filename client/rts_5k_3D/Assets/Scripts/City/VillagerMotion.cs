using UnityEngine;
using UnityEngine.AI;

[RequireComponent(typeof(NavMeshAgent))]
public class VillagerMotion : MonoBehaviour
{
    [SerializeField] private Animator animator;
    [SerializeField] private string walkingParameter = "IsMarching";
    [SerializeField] private float walkingThreshold = 0.05f;
    [SerializeField] private Vector2 speedRange = new Vector2(1f, 1.5f);

    private NavMeshAgent agent;
    private int walkingHash;
    private bool walking;

    private void Awake()
    {
        agent = GetComponent<NavMeshAgent>();
        if (animator == null) animator = GetComponentInChildren<Animator>();
        walkingHash = Animator.StringToHash(walkingParameter);
        agent.speed = Random.Range(speedRange.x, speedRange.y);
    }

    private void Update()
    {
        bool moving = agent.isOnNavMesh && !agent.isStopped && agent.velocity.sqrMagnitude > walkingThreshold * walkingThreshold;
        if (moving == walking) return;
        walking = moving;
        if (animator != null) animator.SetBool(walkingHash, walking);
    }
}
