using System.Security.Claims;
using Microsoft.AspNetCore.SignalR;

namespace Example.Api.Web.Endpoints;

public interface ITodoClient
{
	Task BoardChanged(string board);
}

public sealed class TodoHub : Hub<ITodoClient>
{
	public const string Path = "/api/hubs/todos";
	private const string Shared = "todos:public";

	// Clients cannot choose another user's subscription.
	public async Task Subscribe()
	{
		var group = PrivateGroup(Context.User!);
		await Groups.AddToGroupAsync(Context.ConnectionId, Shared, Context.ConnectionAborted);
		await Groups.AddToGroupAsync(Context.ConnectionId, group, Context.ConnectionAborted);
	}

	private static string PrivateGroup(ClaimsPrincipal user) =>
		"todos:user:" + (user.FindFirstValue("sub") ?? throw new HubException("Missing subject"));

	public static EndpointFilterDelegate Notify(bool personal, EndpointFilterDelegate next) => async context =>
	{
		var http = context.HttpContext;
		var result = await next(context);
		if (HttpMethods.IsGet(http.Request.Method) || result is not IStatusCodeHttpResult { StatusCode: >= 200 and < 300 })
			return result;

		try
		{
			var hub = http.RequestServices.GetRequiredService<IHubContext<TodoHub, ITodoClient>>();
			var group = personal ? PrivateGroup(http.User) : Shared;
			await hub.Clients.Group(group).BoardChanged(personal ? "user" : "public")
				.WaitAsync(TimeSpan.FromSeconds(2));
		}
		catch (Exception error)
		{
			// A notification failure must never turn a committed toggle into a retry.
			http.RequestServices.GetRequiredService<ILogger<TodoHub>>()
				.LogWarning(error, "Board notification failed after a successful write");
		}
		return result;
	};
}
