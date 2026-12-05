using System;
using Cysharp.Threading.Tasks;

public interface ILoadable
{
    string LoadLabel { get; }
    float LoadWeight { get; }

    UniTask LoadAsync(IProgress<float> progress);
}
