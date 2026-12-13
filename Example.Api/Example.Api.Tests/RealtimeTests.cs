using System.Net;
using System.Net.Http.Json;
using System.Threading.Channels;
using Example.Api.Tests.Infrastructure;
using Example.Api.Web.Endpoints;
using Hangfire;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Extensions.DependencyInjection;

namespace Example.Api.Tests;

[Collection("Todo boards")]
public sealed class RealtimeTests(ApiFactory factory)
{
	private static CancellationToken Ct => TestContext.Current.CancellationToken;

	[Fact]
	public async Task Anonymous_subscription_is_rejected()
	{
		using var client = factory.CreateClient();
		var response = await client.PostAsync(TodoHub.Path + "/negotiate?negotiateVersion=1", null, Ct);
		response.StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
	}

	[Theory]
	[InlineData(HttpTransportType.WebSockets)]
	[InlineData(HttpTransportType.LongPolling)]
	public async Task Subscribers_receive_only_their_own_private_changes_and_shared_changes(HttpTransportType transport)
	{
		using var timeout = CancellationTokenSource.CreateLinkedTokenSource(Ct);
		timeout.CancelAfter(TimeSpan.FromSeconds(15));
		var ct = timeout.Token;
		var name = Guid.NewGuid().ToString();
		using var client = factory.CreateClientFor(name);
		var aliceEvents = Channel.CreateUnbounded<string>();
		var bobEvents = Channel.CreateUnbounded<string>();
		// Both subscribers use a different API instance from the writer, forcing Redis fan-out.
		await using var receiver = factory.WithWebHostBuilder(builder => builder.UseSetting("Hangfire:RunServer", "false"));
		await using var alice = Connect(receiver.Server, name, aliceEvents, transport);
		await using var bob = Connect(receiver.Server, "other-" + name, bobEvents, transport);
		await Task.WhenAll(alice.StartAsync(ct), bob.StartAsync(ct));
		await Task.WhenAll(alice.InvokeAsync("Subscribe", ct), bob.InvokeAsync("Subscribe", ct));

		var rejected = await client.PostAsJsonAsync("/api/todo/user", new { label = "" }, ct);
		rejected.StatusCode.ShouldBe(HttpStatusCode.BadRequest);
		(await client.PostAsJsonAsync("/api/todo/user", new { label = name }, ct)).EnsureSuccessStatusCode();
		(await aliceEvents.Reader.ReadAsync(ct)).ShouldBe("user");
		(await client.PostAsJsonAsync("/api/todo", new { label = name }, ct)).EnsureSuccessStatusCode();
		(await aliceEvents.Reader.ReadAsync(ct)).ShouldBe("public");
		(await bobEvents.Reader.ReadAsync(ct)).ShouldBe("public");
	}

	private static HubConnection Connect(TestServer server, string user, Channel<string> events, HttpTransportType transport)
	{
		var connection = new HubConnectionBuilder().WithUrl(new Uri(server.BaseAddress, TodoHub.Path), options =>
		{
			options.Transports = transport;
			options.WebSocketFactory = async (context, token) =>
			{
				var ws = server.CreateWebSocketClient();
				ws.ConfigureRequest = request => request.Headers[TestAuthHandler.UserHeader] = user;
				return await ws.ConnectAsync(context.Uri, token);
			};
			options.HttpMessageHandlerFactory = _ => server.CreateHandler();
			options.Headers[TestAuthHandler.UserHeader] = user;
		}).Build();
		connection.On<string>("BoardChanged", board => { events.Writer.TryWrite(board); });
		return connection;
	}

	[Fact]
	public async Task Private_site_protects_the_shared_board_and_joke()
	{
		await using var site = factory.WithWebHostBuilder(builder => builder.UseSetting("Authentication:RequireLogin", "true"));
		using var client = site.CreateClient();
		(await client.GetAsync("/api/todo", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
		(await client.PostAsJsonAsync("/api/todo", new { label = "denied" }, Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
		(await client.GetAsync("/api/joke/today", Ct)).StatusCode.ShouldBe(HttpStatusCode.Unauthorized);
	}

	[Fact]
	public async Task Preview_waits_for_the_active_label_before_consuming_jobs()
	{
		var path = Path.GetTempFileName();
		try
		{
			await File.WriteAllTextAsync(path, "preview", Ct);
			var queue = "probe" + Guid.NewGuid().ToString("N");
			await using var site = factory.WithWebHostBuilder(builder =>
			{
				builder.UseSetting("Hangfire:RoleFile", path);
				builder.UseSetting("Hangfire:ServerQueue", queue);
			});
			using var client = site.CreateClient();
			var storage = site.Services.GetRequiredService<JobStorage>();
			using var connection = storage.GetConnection();
			var job = site.Services.GetRequiredService<IBackgroundJobClient>().Create(
				Hangfire.Common.Job.FromExpression(() => ProbeJob.Execute()), new Hangfire.States.EnqueuedState(queue));
			await Task.Delay(3500, Ct);
			connection.GetStateData(job)?.Name.ShouldBe("Enqueued");
			await File.WriteAllTextAsync(path, "active", Ct);
			using var timeout = CancellationTokenSource.CreateLinkedTokenSource(Ct);
			timeout.CancelAfter(TimeSpan.FromSeconds(25));
			while (connection.GetStateData(job)?.Name != "Succeeded") await Task.Delay(200, timeout.Token);
		}
		finally { File.Delete(path); }
	}

	[Fact]
	public async Task Hangfire_executes_a_job_from_Mongo()
	{
		var id = factory.Services.GetRequiredService<IBackgroundJobClient>().Enqueue(() => ProbeJob.Execute());
		using var connection = factory.Services.GetRequiredService<JobStorage>().GetConnection();
		using var timeout = CancellationTokenSource.CreateLinkedTokenSource(Ct);
		timeout.CancelAfter(TimeSpan.FromSeconds(20));
		while (connection.GetStateData(id)?.Name != "Succeeded")
			await Task.Delay(150, timeout.Token);
	}
}

public static class ProbeJob
{
	public static void Execute() { }
}
