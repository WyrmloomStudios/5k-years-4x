using UnityEngine;
using UnityEngine.Networking;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

public class ApiClient
{
    private static ApiClient instance;
    public static ApiClient Instance => instance ??= new ApiClient();
    private ApiClient() { }

    private const string BaseUrl = "http://localhost:3000";
    public const string DevLoginEndpoint = "/test/dev-login";

    private static Task WhenSessionReady(string endpoint)
    {
        if (endpoint.StartsWith("/auth/") || endpoint == DevLoginEndpoint) return Task.CompletedTask;
        return AuthManager.WhenSessionReady();
    }

    public async Task<T> Get<T>(string endpoint)
    {
        await WhenSessionReady(endpoint);
        using var request = UnityWebRequest.Get($"{BaseUrl}{endpoint}");
        AttachHeaders(request);

        await SendRequest(request);

        HandleErrors(request);
        return JsonConvert.DeserializeObject<T>(request.downloadHandler.text);
    }

    public async Task<T> Post<T>(string endpoint, object body)
    {
        await WhenSessionReady(endpoint);
        using var request = BuildPost(endpoint, body);

        await SendRequest(request);

        HandleErrors(request);
        return JsonConvert.DeserializeObject<T>(request.downloadHandler.text);
    }

    public async Task Post(string endpoint, object body)
    {
        await WhenSessionReady(endpoint);
        using var request = BuildPost(endpoint, body);

        await SendRequest(request);

        HandleErrors(request);
    }

    public async Task<T> Patch<T>(string endpoint, object body)
    {
        await WhenSessionReady(endpoint);
        using var request = BuildJson("PATCH", endpoint, body);

        await SendRequest(request);

        HandleErrors(request);
        return JsonConvert.DeserializeObject<T>(request.downloadHandler.text);
    }

    public async Task<T> Delete<T>(string endpoint, object body = null)
    {
        await WhenSessionReady(endpoint);
        using var request = BuildDelete(endpoint, body);

        await SendRequest(request);

        HandleErrors(request);
        return JsonConvert.DeserializeObject<T>(request.downloadHandler.text);
    }

    public async Task Delete(string endpoint, object body = null)
    {
        await WhenSessionReady(endpoint);
        using var request = BuildDelete(endpoint, body);

        await SendRequest(request);

        HandleErrors(request);
    }

    private UnityWebRequest BuildPost(string endpoint, object body) => BuildJson("POST", endpoint, body);

    private UnityWebRequest BuildJson(string method, string endpoint, object body)
    {
        var json = JsonConvert.SerializeObject(body ?? new object());
        var bytes = System.Text.Encoding.UTF8.GetBytes(json);

        var request = new UnityWebRequest($"{BaseUrl}{endpoint}", method);
        request.uploadHandler = new UploadHandlerRaw(bytes);
        request.downloadHandler = new DownloadHandlerBuffer();
        AttachHeaders(request);
        return request;
    }

    private UnityWebRequest BuildDelete(string endpoint, object body)
    {
        var request = new UnityWebRequest($"{BaseUrl}{endpoint}", "DELETE");
        request.downloadHandler = new DownloadHandlerBuffer();

        if (body != null)
        {
            var json = JsonConvert.SerializeObject(body);
            var bytes = System.Text.Encoding.UTF8.GetBytes(json);
            request.uploadHandler = new UploadHandlerRaw(bytes);
        }

        AttachHeaders(request);
        return request;
    }

    private Task SendRequest(UnityWebRequest request)
    {
        var tcs = new TaskCompletionSource<bool>();
        var op = request.SendWebRequest();
        op.completed += _ => tcs.SetResult(true);
        return tcs.Task;
    }

    private void AttachHeaders(UnityWebRequest request)
    {
        request.SetRequestHeader("Content-Type", "application/json");

        string token = AuthManager.Instance != null ? AuthManager.Instance.Token : null;
        if (!string.IsNullOrEmpty(token))
            request.SetRequestHeader("Authorization", $"Bearer {token}");
    }

    private void HandleErrors(UnityWebRequest request)
    {
        if (request.result == UnityWebRequest.Result.Success) return;

        var raw = request.downloadHandler?.text;
        Debug.LogError($"[ApiClient] {request.method} {request.url} → {request.responseCode} {raw}");
        throw new ApiException(request.responseCode, ParseErrorCode(raw), raw);
    }

    private static string ParseErrorCode(string raw)
    {
        if (string.IsNullOrEmpty(raw)) return null;

        try
        {
            JToken error = JObject.Parse(raw)["error"];
            return error != null && error.Type == JTokenType.String ? error.Value<string>() : null;
        }
        catch
        {
            return null;
        }
    }
}

public class ApiException : System.Exception
{
    public long StatusCode { get; }
    public string ErrorCode { get; }
    public string Body { get; }

    public ApiException(long statusCode, string errorCode, string body)
        : base($"HTTP {statusCode}: {errorCode ?? body}")
    {
        StatusCode = statusCode;
        ErrorCode = errorCode;
        Body = body;
    }
}
