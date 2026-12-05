using UnityEngine;

public class SelectedMarchSkillHud : MonoBehaviour
{
    [SerializeField] private SkillCastButton castButton;

    private Combatant bound;
    private bool subscribed;

    private void OnEnable()
    {
        TrySubscribe();
    }

    private void Start()
    {
        TrySubscribe();
    }

    private void OnDisable()
    {
        if (subscribed && SelectionManager.Instance != null)
        {
            SelectionManager.Instance.OnSelectionChanged -= OnSelectionChanged;
        }
        subscribed = false;
        Unbind();
    }

    private void TrySubscribe()
    {
        if (subscribed || SelectionManager.Instance == null) return;
        SelectionManager.Instance.OnSelectionChanged += OnSelectionChanged;
        subscribed = true;
        OnSelectionChanged(SelectionManager.Instance.Current);
    }

    private void OnSelectionChanged(Selectable selected)
    {
        Unbind();

        MarchMarker marker = selected != null ? selected.GetComponent<MarchMarker>() : null;
        if (marker == null || !marker.IsOwnMarch || castButton == null)
        {
            castButton?.Configure(null, null);
            return;
        }

        bound = marker.GetComponent<Combatant>();
        castButton.Configure(marker.MarchId, MarchMarker.FindOwnCommander(marker.Data));
        if (bound == null) return;

        bound.OnCombatChanged += castButton.SetInCombat;
        bound.OnRageChanged += OnRageChanged;
        bound.OnSkillCast += castButton.OnCast;
        bound.OnSkillCastRefused += castButton.OnRejected;
        castButton.SetInCombat(bound.InCombat);
        castButton.SetRage(bound.Rage);
    }

    private void OnRageChanged(int rage, int maxRage)
    {
        castButton.SetRage(rage);
    }

    private void Unbind()
    {
        if (bound == null) return;
        bound.OnCombatChanged -= castButton.SetInCombat;
        bound.OnRageChanged -= OnRageChanged;
        bound.OnSkillCast -= castButton.OnCast;
        bound.OnSkillCastRefused -= castButton.OnRejected;
        bound = null;
    }
}
