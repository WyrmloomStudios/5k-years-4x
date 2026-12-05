using System.Globalization;
using UnityEngine;
using TMPro;

public class AllianceOfficeFrame : MonoBehaviour
{
    [Header("References")]
    [SerializeField] public TextMeshProUGUI memberName;
    [SerializeField] public TextMeshProUGUI memberRank;
    [SerializeField] public TextMeshProUGUI memberPower;

    [Header("Vacant Office")]
    [SerializeField] private string vacantName = "Vacant";
    [SerializeField] private string vacantPower = "-";

    public void Bind(AllianceMemberDto member, string rankName)
    {
        if (memberRank != null) memberRank.text = rankName;

        if (member == null)
        {
            if (memberName != null) memberName.text = vacantName;
            if (memberPower != null) memberPower.text = vacantPower;
            return;
        }

        if (memberName != null) memberName.text = member.Username;
        if (memberPower != null)
            memberPower.text = member.Power.ToString("N0", CultureInfo.InvariantCulture);
    }
}