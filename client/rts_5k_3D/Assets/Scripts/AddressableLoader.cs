using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.AddressableAssets;
using UnityEngine.ResourceManagement.AsyncOperations;

public class AddressableLoader : MonoBehaviour
{
    private readonly Dictionary<string, AsyncOperationHandle> handlesBySlot = new Dictionary<string, AsyncOperationHandle>();

    public static AddressableLoader For(GameObject target)
    {
        AddressableLoader existingLoader = target.GetComponent<AddressableLoader>();
        return existingLoader != null ? existingLoader : target.AddComponent<AddressableLoader>();
    }

    public void LoadSprite(string key, Action<Sprite> onComplete, string slot = null, string fallbackKey = null)
    {
        Load(key, onComplete, slot, fallbackKey);
    }

    public void LoadPrefab(string key, Action<GameObject> onComplete, string slot = null, string fallbackKey = null)
    {
        Load(key, onComplete, slot, fallbackKey);
    }

    public void LoadTexture(string key, Action<Texture2D> onComplete, string slot = null, string fallbackKey = null)
    {
        Load(key, onComplete, slot, fallbackKey);
    }

    public void Load<TAsset>(string key, Action<TAsset> onComplete, string slot = null, string fallbackKey = null) where TAsset : UnityEngine.Object
    {
        if (string.IsNullOrEmpty(key)) {
            Debug.LogWarning($"[AddressableLoader] Empty {typeof(TAsset).Name} key for slot '{slot}' on {name}.");
            LoadFallback(fallbackKey, onComplete, slot, "key was empty");
            return;
        }

        string resolvedSlot = string.IsNullOrEmpty(slot) ? key : slot;
        Release(resolvedSlot);

        AsyncOperationHandle<TAsset> handle;
        try {
            handle = Addressables.LoadAssetAsync<TAsset>(key);
        }
        catch (Exception exception) {
            Debug.LogError($"[AddressableLoader] Could not start load of {typeof(TAsset).Name} '{key}' for slot '{resolvedSlot}' on {name}: {exception.Message}");
            LoadFallback(fallbackKey, onComplete, slot, $"'{key}' could not start loading");
            return;
        }

        AsyncOperationHandle trackedHandle = handle;
        handlesBySlot[resolvedSlot] = trackedHandle;

        handle.Completed += completedHandle => {
            if (this == null) return;

            if (!handlesBySlot.TryGetValue(resolvedSlot, out AsyncOperationHandle currentHandle)) return;
            if (!currentHandle.Equals(trackedHandle)) return;

            if (completedHandle.Status != AsyncOperationStatus.Succeeded) {
                string reason = completedHandle.OperationException?.Message ?? "no address in any loaded catalog";
                Debug.LogError($"[AddressableLoader] Failed to load {typeof(TAsset).Name} '{key}' for slot '{resolvedSlot}' on {name}: {reason}");
                LoadFallback(fallbackKey, onComplete, slot, $"'{key}' failed to load");
                return;
            }

            if (completedHandle.Result == null) {
                Debug.LogError($"[AddressableLoader] Loaded '{key}' for slot '{resolvedSlot}' on {name} but it is not a {typeof(TAsset).Name}.");
                LoadFallback(fallbackKey, onComplete, slot, $"'{key}' is not a {typeof(TAsset).Name}");
                return;
            }

            onComplete?.Invoke(completedHandle.Result);
        };
    }

    private void LoadFallback<TAsset>(string fallbackKey, Action<TAsset> onComplete, string slot, string reason) where TAsset : UnityEngine.Object
    {
        if (string.IsNullOrEmpty(fallbackKey)) return;

        Debug.LogWarning($"[AddressableLoader] Falling back to '{fallbackKey}' on {name} because {reason}.");
        Load(fallbackKey, onComplete, slot);
    }

    public void Release(string slot)
    {
        if (!handlesBySlot.TryGetValue(slot, out AsyncOperationHandle handle)) return;
        handlesBySlot.Remove(slot);
        if (handle.IsValid()) Addressables.Release(handle);
    }

    public void ReleaseAll()
    {
        foreach (AsyncOperationHandle handle in handlesBySlot.Values) {
            if (handle.IsValid()) Addressables.Release(handle);
        }
        handlesBySlot.Clear();
    }

    private void OnDestroy()
    {
        ReleaseAll();
    }
}
