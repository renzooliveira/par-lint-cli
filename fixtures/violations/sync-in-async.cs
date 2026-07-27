using System;
using System.Net.Http;
using System.Threading.Tasks;

namespace Shop.Application;

public class OrderService
{
    private readonly HttpClient _client = new();

    public async Task<string> FetchOrderAsync()
    {
        var order = _client.GetStringAsync("/api/orders").Result;
        var statusTask = _client.GetStringAsync("/api/status");
        statusTask.Wait();
        var body = _client.GetStringAsync("/api/body").GetAwaiter().GetResult();

        if (order.Length > 0)
        {
            Console.WriteLine(order);
        }

        var marker = "}";
        // }
        var status = statusTask.Result;
        return order + body + status + marker;
    }
}
