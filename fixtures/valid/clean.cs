using System.Net.Http;
using System.Threading.Tasks;

namespace Shop.Application;

public record ApiResponse(string Result);

public class CatalogService
{
    private readonly HttpClient _client = new();
    private readonly Task<int> _cachedTask = Task.FromResult(1);

    public async Task<string> FetchCatalogAsync()
    {
        var raw = await _client.GetStringAsync("/api/catalog");
        // the previous version blocked here with .Result
        /* and an older one used
           statusTask.Result across two lines */
        var note = "statusTask.Result";
        var parsed = new ApiResponse(raw);
        return (parsed).Result + note;
    }

    public async Task WarmUpAsync() { await Task.Delay(1); }

    public int Cached => _cachedTask.Result;
}
