using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;

public class HeraldryCatalog
{
    private static HeraldryCatalog instance;
    public static HeraldryCatalog Instance => instance ??= new HeraldryCatalog();
    private HeraldryCatalog() { }

    private readonly Dictionary<string, List<HeraldryOptionDto>> optionsByLayer = new Dictionary<string, List<HeraldryOptionDto>>();
    private readonly Dictionary<string, HeraldryOptionDto> optionsByKey = new Dictionary<string, HeraldryOptionDto>();
    private Task loadTask;

    public bool IsLoaded { get; private set; }

    public async Task<List<HeraldryOptionDto>> GetLayer(string layer)
    {
        await Load();
        return optionsByLayer.TryGetValue(layer, out List<HeraldryOptionDto> options)
            ? options
            : new List<HeraldryOptionDto>();
    }

    public HeraldryOptionDto Find(string key)
    {
        if (string.IsNullOrEmpty(key)) return null;
        return optionsByKey.TryGetValue(key, out HeraldryOptionDto option) ? option : null;
    }

    public Task Load()
    {
        return loadTask ??= FetchOptions();
    }

    private async Task FetchOptions()
    {
        try
        {
            HeraldryOptionsResponse response = await ApiClient.Instance.Get<HeraldryOptionsResponse>("/heraldry/options");
            Ingest(response?.Options);
            IsLoaded = true;
        }
        catch (System.Exception exception)
        {
            loadTask = null;
            Debug.LogError($"[HeraldryCatalog] Failed to load options: {exception.Message}");
            throw;
        }
    }

    private void Ingest(HeraldryOptionDto[] options)
    {
        optionsByLayer.Clear();
        optionsByKey.Clear();
        if (options == null) return;

        foreach (HeraldryOptionDto option in options)
        {
            if (option == null || string.IsNullOrEmpty(option.Key)) continue;

            optionsByKey[option.Key] = option;

            if (!optionsByLayer.TryGetValue(option.Layer, out List<HeraldryOptionDto> layerOptions))
            {
                layerOptions = new List<HeraldryOptionDto>();
                optionsByLayer[option.Layer] = layerOptions;
            }
            layerOptions.Add(option);
        }
    }
}
