using UnityEngine;
using UnityEngine.SceneManagement;
using System.Threading.Tasks;
using UnityEngine.Networking;

public class AuthManager : MonoBehaviour
{
    private static AuthManager instance;
    public static AuthManager Instance => instance;

    [Tooltip("Dev account slot used when neither -account N nor a Play Mode Scenario 'accountN' tag picks one.")]
    [Range(DevAccount.MinSlot, DevAccount.MaxSlot)]
    [SerializeField] private int devSlot = 1;
    [SerializeField] private Faction devFaction = Faction.human;

    private static TaskCompletionSource<bool> sessionReady = new TaskCompletionSource<bool>();

    public int DevSlot { get; private set; }

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
    private static void ResetStatics()
    {
        instance = null;
        sessionReady = new TaskCompletionSource<bool>();
    }
    public static Task WhenSessionReady()
    {
        if (instance != null && instance.IsLoggedIn) return Task.CompletedTask;
        return sessionReady.Task;
    }

    private void Awake()
    {
        if (instance != null) { Destroy(gameObject); return; }
        instance = this;
        DontDestroyOnLoad(gameObject);
        if (DevAccount.Enabled) _ = DevLogin();
    }

    private async Task DevLogin()
    {
        DevSlot = DevAccount.ResolveSlot(devSlot);
        int attempt = 0;
        while (this != null && !IsLoggedIn)
        {
            try
            {
                AuthResponse response = await ApiClient.Instance.Post<AuthResponse>(ApiClient.DevLoginEndpoint, new
                {
                    slot = DevSlot,
                    faction = devFaction.ToString(),
                });
                if (this == null) return;
                AdoptSession(response);
                Debug.Log($"[AuthManager] Dev account {DevSlot}: {response.player.username}, kingdom {response.kingdom.id}");
                return;
            }
            catch (System.Exception exception)
            {
                attempt++;
                Debug.LogWarning($"[AuthManager] Dev login for slot {DevSlot} failed (attempt {attempt}): {exception.Message}");
                await Task.Delay(Mathf.Min(10000, 1000 * attempt));
            }
        }
    }

    public string Token { get; private set; }
    public string PlayerId { get; private set; }
    public string KingdomId { get; private set; }
    public Faction Faction { get; private set; } = Faction.human;
    public string Username { get; private set; }
    public string AllianceTag { get; private set; }
    public string AllianceId { get; private set; }
    public bool IsLoggedIn => !string.IsNullOrEmpty(Token);

    public void ApplySessionInfo(string username, string allianceTag, string allianceId = null)
    {
        Username = username;
        AllianceTag = allianceTag;
        AllianceId = allianceId;
    }

    public void SetAllianceTag(string allianceTag, string allianceId = null)
    {
        AllianceTag = allianceTag;
        AllianceId = allianceId;
    }

    private const string TokenKey = "auth_token";

    public void CheckSavedSession()
    {
        var saved = PlayerPrefs.GetString(TokenKey, null);

        if (!string.IsNullOrEmpty(saved))
        {
            Token = saved;
            SceneManager.LoadScene("WorldMap");
        }
        else
        {
            SceneManager.LoadScene("Login");
        }
    }

    public async Task<bool> Register(string username, string email, string password, string kingdomName, Faction faction)
    {
        try
        {
            var response = await ApiClient.Instance.Post<AuthResponse>("/auth/register", new
            {
                username,
                email,
                password,
                kingdomName,
                faction
            });

            ApplySession(response);
            return true;
        }
        catch (System.Exception e)
        {
            Debug.LogError($"[AuthManager] Register failed: {e.Message}");
            return false;
        }
    }

    public async Task<bool> Login(string email, string password)
    {
        try
        {
            var response = await ApiClient.Instance.Post<AuthResponse>("/auth/login", new
            {
                email,
                password
            });

            ApplySession(response);
            return true;
        }
        catch (System.Exception e)
        {
            Debug.LogError($"[AuthManager] Login failed: {e.Message}");
            return false;
        }
    }

    public void Logout()
    {
        ChatStore.Instance.Clear();
        Token = null;
        PlayerId = null;
        KingdomId = null;
        if (sessionReady.Task.IsCompleted) sessionReady = new TaskCompletionSource<bool>();
        PlayerPrefs.DeleteKey(TokenKey);
        SceneManager.LoadScene("Login");
    }

    private void ApplySession(AuthResponse response)
    {
        AdoptSession(response);

        PlayerPrefs.SetString(TokenKey, Token);
        PlayerPrefs.Save();

        SceneManager.LoadScene("WorldMap");
    }

    private void AdoptSession(AuthResponse response)
    {
        Token = response.token;
        PlayerId = response.player.id;
        Username = response.player.username;
        KingdomId = response.kingdom.id;
        Faction = response.kingdom.faction;
        sessionReady.TrySetResult(true);
    }
}

[System.Serializable]
public class AuthResponse
{
    public string token;
    public PlayerData player;
    public KingdomData kingdom;
}

[System.Serializable]
public class PlayerData
{
    public string id;
    public string username;
    public string email;
}
