using System.Collections.Generic;
using UnityEngine;

public class DamagePopupAnchor : MonoBehaviour {
    private readonly List<bool> occupiedSlots = new List<bool>();
    private int sameFrameIndex;
    private int lastSpawnFrame = -1;

    public int SameFrameIndex => sameFrameIndex;
    public int LiveCount { get; private set; }

    public void AdvanceSpawn() {
        sameFrameIndex = Time.frameCount == lastSpawnFrame ? sameFrameIndex + 1 : 0;
        lastSpawnFrame = Time.frameCount;
    }

    public int AcquireSlot() {
        LiveCount++;
        for (int index = 0; index < occupiedSlots.Count; index++) {
            if (occupiedSlots[index]) continue;
            occupiedSlots[index] = true;
            return index;
        }
        occupiedSlots.Add(true);
        return occupiedSlots.Count - 1;
    }

    public void ReleaseSlot(int slot) {
        if (slot < 0) return;
        LiveCount = Mathf.Max(0, LiveCount - 1);
        if (slot < occupiedSlots.Count) occupiedSlots[slot] = false;
        while (occupiedSlots.Count > 0 && !occupiedSlots[occupiedSlots.Count - 1]) {
            occupiedSlots.RemoveAt(occupiedSlots.Count - 1);
        }
    }
}
