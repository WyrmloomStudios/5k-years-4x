using System;
using System.Collections.Generic;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

public class AllianceJoinPage : MonoBehaviour
{
    [Header("References")]
    [SerializeField] private TMP_InputField searchInput;
    [SerializeField] private Button searchButton;
    [SerializeField] private Button backButton;
    [SerializeField] private Transform alliancesContent;
    [SerializeField] private AllianceListRow allianceRowPrefab;
    [SerializeField] private Transform invitesContent;
    [SerializeField] private AllianceInviteRow inviteRowPrefab;
    [SerializeField] private GameObject invitesGroup;
    [SerializeField] private TextMeshProUGUI statusText;

    private readonly List<GameObject> spawned = new List<GameObject>();
    private AlliancePage panel;
    private bool busy;

    private void Awake()
    {
        panel = GetComponentInParent<AlliancePage>(true);
        if (searchButton != null) searchButton.onClick.AddListener(Refresh);
        if (backButton != null) backButton.onClick.AddListener(() => panel?.ShowBranchPage());
        if (searchInput != null) searchInput.onSubmit.AddListener(_ => Refresh());
    }

    private void OnEnable()
    {
        SetStatus(null);
        Refresh();
    }

    private void OnDisable()
    {
        Clear();
    }

    private async void Refresh()
    {
        if (busy) return;
        busy = true;
        try
        {
            string query = searchInput != null ? searchInput.text : null;
            List<AllianceDto> alliances = await AllianceManager.Instance.ListAlliances(query);
            List<AllianceInviteDto> invites = await AllianceManager.Instance.FetchInvites();
            if (this == null || !isActiveAndEnabled) return;
            Clear();
            BindInvites(invites);
            BindAlliances(alliances);
        }
        catch (ApiException exception)
        {
            SetStatus(Describe(exception));
        }
        catch (Exception)
        {
            SetStatus("Could not reach the server. Try again.");
        }
        finally
        {
            busy = false;
        }
    }

    private void BindAlliances(List<AllianceDto> alliances)
    {
        if (alliancesContent == null || allianceRowPrefab == null) return;
        foreach (AllianceDto alliance in alliances)
        {
            AllianceListRow row = Instantiate(allianceRowPrefab, alliancesContent);
            row.Bind(alliance, OnAllianceAction);
            spawned.Add(row.gameObject);
        }
        if (alliances.Count == 0) SetStatus("No alliances found.");
    }

    private void BindInvites(List<AllianceInviteDto> invites)
    {
        if (invitesGroup != null) invitesGroup.SetActive(invites.Count > 0);
        if (invitesContent == null || inviteRowPrefab == null) return;
        foreach (AllianceInviteDto invite in invites)
        {
            AllianceInviteRow row = Instantiate(inviteRowPrefab, invitesContent);
            row.Bind(invite, OnInviteResponse);
            spawned.Add(row.gameObject);
        }
    }

    private async void OnAllianceAction(AllianceDto alliance)
    {
        if (busy || alliance == null) return;
        busy = true;
        SetStatus(null);
        try
        {
            if (alliance.JoinType == "open")
            {
                await AllianceManager.Instance.JoinAlliance(alliance.Id);
                panel?.ShowActiveAlliancePage();
            }
            else
            {
                await AllianceManager.Instance.ApplyToAlliance(alliance.Id, "");
                SetStatus($"Application sent to [{alliance.Tag}] {alliance.Name}.");
            }
        }
        catch (ApiException exception)
        {
            SetStatus(Describe(exception));
        }
        catch (Exception)
        {
            SetStatus("Could not reach the server. Try again.");
        }
        finally
        {
            busy = false;
        }
    }

    private async void OnInviteResponse(AllianceInviteDto invite, bool accept)
    {
        if (busy || invite == null) return;
        busy = true;
        SetStatus(null);
        try
        {
            await AllianceManager.Instance.RespondToRequest(invite.RequestId, accept);
            if (accept) panel?.ShowActiveAlliancePage();
            else
            {
                busy = false;
                Refresh();
            }
        }
        catch (ApiException exception)
        {
            SetStatus(Describe(exception));
        }
        catch (Exception)
        {
            SetStatus("Could not reach the server. Try again.");
        }
        finally
        {
            busy = false;
        }
    }

    private void Clear()
    {
        foreach (GameObject row in spawned)
        {
            if (row != null) Destroy(row);
        }
        spawned.Clear();
    }

    private void SetStatus(string message)
    {
        if (statusText == null) return;
        statusText.text = message ?? "";
        statusText.gameObject.SetActive(!string.IsNullOrEmpty(message));
    }

    private static string Describe(ApiException error)
    {
        switch (error.ErrorCode)
        {
            case "ALREADY_IN_ALLIANCE": return "You are already in an alliance.";
            case "REQUEST_PENDING": return "You already have a pending request there.";
            case "INVITE_REQUIRED": return "That alliance is invite only.";
            case "APPLICATION_REQUIRED": return "That alliance takes applications.";
            case "ALLIANCE_IS_OPEN": return "That alliance is open; just join it.";
            case "ALLIANCE_NOT_FOUND": return "That alliance no longer exists.";
            case "REQUEST_NOT_FOUND": return "That invite is no longer open.";
            default: return "That didn't work. Try again.";
        }
    }
}
