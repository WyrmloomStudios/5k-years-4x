using System;
using Cysharp.Threading.Tasks;

public class SceneLoadLoadable : ILoadable
{
    private readonly string sceneName;

    public SceneLoadLoadable(string sceneName)
    {
        this.sceneName = sceneName;
    }

    public string LoadLabel => "Entering world";
    public float LoadWeight => 2f;

    public async UniTask LoadAsync(IProgress<float> progress)
    {
        await SceneSwapper.Instance.LoadInitialScene(sceneName);
        progress?.Report(1f);
    }
}
