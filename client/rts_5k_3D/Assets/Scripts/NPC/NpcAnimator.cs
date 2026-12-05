using UnityEngine;

public class NpcAnimator : MonoBehaviour
{
    [SerializeField] private Animator animator;
    [SerializeField] private string movingParameter = "IsMarching";
    [SerializeField] private string combatParameter = "InCombat";
    [SerializeField] private string deathParameter = "Die";
    [SerializeField] private Vector2 idleOffsetRange = new Vector2(0f, 1f);
    [SerializeField] private float fallbackDeathSeconds = 2.5f;

    private int movingHash;
    private int combatHash;
    private int deathHash;
    private bool dead;

    private void Awake()
    {
        if (animator == null) animator = GetComponentInChildren<Animator>();
        movingHash = Animator.StringToHash(movingParameter);
        combatHash = Animator.StringToHash(combatParameter);
        deathHash = Animator.StringToHash(deathParameter);
        if (Ready())
            animator.Play(0, 0, Random.Range(idleOffsetRange.x, idleOffsetRange.y));
    }

    private bool Ready() => animator != null && animator.runtimeAnimatorController != null;

    public void SetMoving(bool moving)
    {
        if (!Ready() || dead) return;
        animator.SetBool(movingHash, moving);
    }

    public void SetCombat(bool inCombat)
    {
        if (!Ready() || dead) return;
        animator.SetBool(combatHash, inCombat);
    }

    public float PlayDeath()
    {
        if (!Ready()) return 0f;
        float seconds = DeathSeconds();
        if (dead) return seconds;
        dead = true;
        animator.SetBool(movingHash, false);
        animator.SetBool(combatHash, false);
        animator.SetTrigger(deathHash);
        return seconds;
    }

    private float DeathSeconds()
    {
        foreach (AnimationClip clip in animator.runtimeAnimatorController.animationClips)
        {
            if (clip != null && clip.name.ToLowerInvariant().Contains("death")) return clip.length;
        }
        return fallbackDeathSeconds;
    }
}
