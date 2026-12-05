using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using TMPro;

public class AllianceCreatePage : MonoBehaviour
{
    [Header("References")]
    [SerializeField] private TMP_InputField allianceNameInputField;
    [SerializeField] private TMP_InputField allianceTagInputField;
    [SerializeField] private TMP_InputField allianceDescriptionInputField;
    [SerializeField] private TMP_Dropdown languageDropdown;
    [SerializeField] private SlidingInputField requirementInputField;
    [SerializeField] private Button createAllianceButton;
    [SerializeField] private TextMeshProUGUI errorLabel;

    [Header("Validation")]
    [SerializeField] private int nameMinLength = 3;
    [SerializeField] private int nameMaxLength = 20;
    [SerializeField] private int tagMinLength = 3;
    [SerializeField] private int tagMaxLength = 3;
    [SerializeField] private int descriptionMinLength = 1;
    [SerializeField] private int descriptionMaxLength = 200;

    private static readonly (string Code, string Label)[] Languages =
    {
        ("EN-US", "English"),
        ("ES", "Spanish"),
        ("PT-BR", "Portuguese"),
        ("ZH-HANS", "Chinese"),
        ("RU", "Russian"),
        ("FR", "French"),
        ("KO", "Korean"),
        ("DE", "German"),
        ("JA", "Japanese"),
        ("TR", "Turkish"),
        ("VI", "Vietnamese"),
        ("AR", "Arabic"),
    };

    private static readonly (string Code, string Label)[] JoinTypes =
    {
        ("open", "Open"),
        ("application", "Application"),
        ("invite_only", "Invite Only"),
    };

    private bool isSubmitting;

    private void Awake()
    {
        PopulateOptions();
        ApplyCharacterLimits();

        createAllianceButton.onClick.AddListener(OnCreateAllianceButtonClicked);

        allianceNameInputField.onValueChanged.AddListener(OnTextChanged);
        allianceTagInputField.onValueChanged.AddListener(OnTextChanged);
        allianceDescriptionInputField.onValueChanged.AddListener(OnTextChanged);
        languageDropdown.onValueChanged.AddListener(OnDropdownChanged);
        requirementInputField.ValueChanged += OnRequirementChanged;
    }

    private void OnDestroy()
    {
        createAllianceButton.onClick.RemoveListener(OnCreateAllianceButtonClicked);

        allianceNameInputField.onValueChanged.RemoveListener(OnTextChanged);
        allianceTagInputField.onValueChanged.RemoveListener(OnTextChanged);
        allianceDescriptionInputField.onValueChanged.RemoveListener(OnTextChanged);
        languageDropdown.onValueChanged.RemoveListener(OnDropdownChanged);
        requirementInputField.ValueChanged -= OnRequirementChanged;
    }

    private void OnEnable()
    {
        ShowError(null);
    }

    public void ResetForm()
    {
        allianceNameInputField.SetTextWithoutNotify(string.Empty);
        allianceTagInputField.SetTextWithoutNotify(string.Empty);
        allianceDescriptionInputField.SetTextWithoutNotify(string.Empty);
        languageDropdown.SetValueWithoutNotify(0);
        requirementInputField.SetIndex(0);
        ShowError(null);
    }

    public async void OnCreateAllianceButtonClicked()
    {
        if (isSubmitting) return;

        string error = Validate();
        if (error != null)
        {
            ShowError(error);
            return;
        }

        ShowError(null);
        SetSubmitting(true);

        try
        {
            await AllianceManager.Instance.CreateAlliance(BuildRequest());
            if (this == null) return;

            ResetForm();
        }
        catch (ApiException exception)
        {
            ShowError(DescribeError(exception));
        }
        catch (Exception exception)
        {
            Debug.LogError($"[AllianceCreatePage] Create failed: {exception}");
            ShowError("Could not reach the server. Try again.");
        }
        finally
        {
            SetSubmitting(false);
        }
    }

    private static string DescribeError(ApiException error)
    {
        switch (error.ErrorCode)
        {
            case "NAME_TAKEN": return "That alliance name is taken.";
            case "TAG_TAKEN": return "That alliance tag is taken.";
            case "ALREADY_IN_ALLIANCE": return "You are already in an alliance.";
            default: return "Could not create the alliance. Try again.";
        }
    }

    private void SetSubmitting(bool submitting)
    {
        isSubmitting = submitting;
        if (createAllianceButton != null) createAllianceButton.interactable = !submitting;
    }

    private void ApplyCharacterLimits()
    {
        if (allianceNameInputField != null) allianceNameInputField.characterLimit = nameMaxLength;
        if (allianceTagInputField != null) allianceTagInputField.characterLimit = tagMaxLength;
        if (allianceDescriptionInputField != null) allianceDescriptionInputField.characterLimit = descriptionMaxLength;
    }

    private void PopulateOptions()
    {
        if (languageDropdown != null)
        {
            List<string> languageLabels = new List<string>(Languages.Length);
            foreach ((string Code, string Label) language in Languages) languageLabels.Add(language.Label);

            languageDropdown.ClearOptions();
            languageDropdown.AddOptions(languageLabels);
        }

        if (requirementInputField != null)
        {
            List<string> joinTypeLabels = new List<string>(JoinTypes.Length);
            foreach ((string Code, string Label) joinType in JoinTypes) joinTypeLabels.Add(joinType.Label);

            requirementInputField.SetValues(joinTypeLabels);
        }
    }

    private string Validate()
    {
        string name = Trimmed(allianceNameInputField);
        if (name.Length == 0) return "Enter an alliance name.";
        if (name.Length < nameMinLength) return $"Alliance name must be at least {nameMinLength} characters.";
        if (name.Length > nameMaxLength) return $"Alliance name must be {nameMaxLength} characters or fewer.";

        string tag = Trimmed(allianceTagInputField);
        if (tag.Length == 0) return "Enter an alliance tag.";
        if (tag.Length < tagMinLength) return $"Alliance tag must be at least {tagMinLength} characters.";
        if (tag.Length > tagMaxLength) return $"Alliance tag must be {tagMaxLength} characters or fewer.";

        string description = Trimmed(allianceDescriptionInputField);
        if (description.Length == 0) return "Enter an alliance description.";
        if (description.Length < descriptionMinLength) return $"Alliance description must be at least {descriptionMinLength} characters.";
        if (description.Length > descriptionMaxLength) return $"Alliance description must be {descriptionMaxLength} characters or fewer.";

        if (SelectedLanguage().Length == 0) return "Choose a language.";

        if (SelectedJoinType().Length == 0) return "Choose a join requirement.";

        return null;
    }

    public bool IsValid => Validate() == null;

    private AllianceCreateRequest BuildRequest()
    {
        return new AllianceCreateRequest
        {
            Name = Trimmed(allianceNameInputField),
            Tag = Trimmed(allianceTagInputField),
            Description = Trimmed(allianceDescriptionInputField),
            Language = SelectedLanguage(),
            JoinType = SelectedJoinType(),
        };
    }

    private string SelectedLanguage()
    {
        if (languageDropdown == null) return string.Empty;

        int index = languageDropdown.value;
        return index >= 0 && index < Languages.Length ? Languages[index].Code : string.Empty;
    }

    private string SelectedJoinType()
    {
        if (requirementInputField == null) return string.Empty;

        int index = requirementInputField.CurrentIndex;
        return index >= 0 && index < JoinTypes.Length ? JoinTypes[index].Code : string.Empty;
    }

    private static string Trimmed(TMP_InputField field)
    {
        return field == null || field.text == null ? string.Empty : field.text.Trim();
    }

    private void OnTextChanged(string text) => ShowError(null);

    private void OnDropdownChanged(int index) => ShowError(null);

    private void OnRequirementChanged(int index, string value) => ShowError(null);

    private void ShowError(string message)
    {
        if (errorLabel == null) return;

        errorLabel.text = message ?? string.Empty;
        errorLabel.gameObject.SetActive(!string.IsNullOrEmpty(message));
    }
}
