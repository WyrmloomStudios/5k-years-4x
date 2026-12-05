using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

public class HeraldryBuilder : MonoBehaviour
{
    public const string TrimLayer = "trim";

    [Header("Layers")]
    [SerializeField] private Image trimLayer;

    private readonly List<HeraldryOptionDto> trimOptions = new List<HeraldryOptionDto>();
    private string trimId;

    private Color trimColor = Color.white;

    public IReadOnlyList<HeraldryOptionDto> TrimOptions => trimOptions;
    public string TrimId => trimId;
    public Color TrimColor => trimColor;

    public event Action<IReadOnlyList<HeraldryOptionDto>> TrimOptionsLoaded;

    private void Start()
    {
        LoadTrimOptions();
    }

    private async void LoadTrimOptions()
    {
        List<HeraldryOptionDto> options;
        try
        {
            options = await HeraldryCatalog.Instance.GetLayer(TrimLayer);
        }
        catch (Exception exception)
        {
            Debug.LogError($"[HeraldryBuilder] Could not load trim options: {exception.Message}");
            return;
        }

        if (this == null) return;

        trimOptions.Clear();
        trimOptions.AddRange(options);

        if (trimOptions.Count == 0) Debug.LogWarning("[HeraldryBuilder] No trim options — is heraldry_options seeded?");
        else if (string.IsNullOrEmpty(trimId)) SetTrim(trimOptions[0].Key);

        TrimOptionsLoaded?.Invoke(trimOptions);
    }

    public void SetTrim(string trimId)
    {
        this.trimId = trimId;
        ApplyLayer(trimLayer, trimId, trimColor, TrimLayer);
    }

    public void SetTrimColor(Color color)
    {
        trimColor = color;
        if (trimLayer != null) trimLayer.color = trimColor;
    }

    public void BuildHeraldry()
    {
        ApplyLayer(trimLayer, trimId, trimColor, TrimLayer);
    }

    private void ApplyLayer(Image layer, string optionKey, Color color, string slot)
    {
        if (layer == null) return;

        HeraldryOptionDto option = HeraldryCatalog.Instance.Find(optionKey);
        if (option == null || string.IsNullOrEmpty(option.SpriteKey))
        {
            layer.enabled = false;
            return;
        }

        layer.color = color;
        AddressableLoader.For(gameObject).LoadSprite(option.SpriteKey, sprite => {
            if (layer == null) return;

            layer.sprite = sprite;
            layer.enabled = true;
        }, slot);
    }
}
