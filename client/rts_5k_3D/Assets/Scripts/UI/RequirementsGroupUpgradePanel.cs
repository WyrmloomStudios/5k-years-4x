using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using TMPro;

public enum typeOfRequirement
{
    Resource,
    Building
}

public class UpgradeableRequirement
{
    public int required;
    public int current = 0;
    public Sprite icon;
    public typeOfRequirement type;
    public string title;
}

public class RequirementsGroupUpgradePanel : MonoBehaviour
{
    
    [SerializeField] private GameObject resourceRequirementPrefab;
    [SerializeField] private GameObject levelRequirementPrefab;
    [SerializeField] private GameObject leftSideContainer;
    [SerializeField] private GameObject rightSideContainer;
    [SerializeField] private TextMeshProUGUI titleText;

    public void BuildResourceRequirements(List<UpgradeableRequirement> requirements)
    {
        Debug.Log("Requirements: " + requirements.Count);
        foreach (UpgradeableRequirement requirement in requirements)
        {   
            requirement.title = "Resources";
            if (requirement.type == typeOfRequirement.Resource)
            {
                GameObject row = Instantiate(resourceRequirementPrefab, rightSideContainer.transform);
                Debug.Log("Resource requirement: " + requirement.required);
                row.GetComponent<ResourceRequirement>()?.Set(requirement.required);
            }
            else if (requirement.type == typeOfRequirement.Building)
            {
                titleText.text = requirement.title;
                GameObject row = Instantiate(levelRequirementPrefab, rightSideContainer.transform);
                row.GetComponent<LevelRequirementGroup>()?.Set(requirement.required, requirement.current);
            }
        }
    }
}
