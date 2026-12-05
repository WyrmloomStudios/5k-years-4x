using System;
using Cysharp.Threading.Tasks;
using UnityEngine;

public class AllianceLoadable : ILoadable
{
    public string LoadLabel => "Loading alliance";
    public float LoadWeight => 1f;

    public async UniTask LoadAsync(IProgress<float> progress)
    {
        try
        {
            await AllianceManager.Instance.FetchMine();
            progress?.Report(0.5f);
            if (AllianceManager.Instance.IsInAlliance) await AllianceManager.Instance.FetchMembers();
        }
        catch (Exception exception)
        {
            Debug.LogError($"[AllianceLoadable] Alliance load failed: {exception.Message}");
        }
        progress?.Report(1f);
    }
}
