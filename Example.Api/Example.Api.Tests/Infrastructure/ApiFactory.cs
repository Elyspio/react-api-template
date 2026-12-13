using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Testcontainers.MongoDb;
using Testcontainers.Redis;

namespace Example.Api.Tests.Infrastructure;

/// <summary>
///     The real API over real MongoDB and Redis (Testcontainers). Keycloak is replaced by <see cref="TestAuthHandler" />
///     and JokeAPI by <see cref="FakeJokeApi" />.
/// </summary>
public sealed class ApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
	private readonly MongoDbContainer? _mongo = Environment.GetEnvironmentVariable("TEST_MONGO_URL") is null
		? new MongoDbBuilder("mongo:8.0").Build() : null;
	private readonly RedisContainer? _redis = Environment.GetEnvironmentVariable("TEST_REDIS_URL") is null
		? new RedisBuilder("redis:8.2").Build() : null;

	public FakeJokeApi JokeApi { get; } = new();

	public async ValueTask InitializeAsync()
	{
		await Task.WhenAll(_mongo?.StartAsync() ?? Task.CompletedTask, _redis?.StartAsync() ?? Task.CompletedTask);
		// Start the shared host once before xUnit runs test collections in parallel.
		_ = Server;
	}

	public override async ValueTask DisposeAsync()
	{
		await base.DisposeAsync();
		if (_mongo is not null) await _mongo.DisposeAsync();
		if (_redis is not null) await _redis.DisposeAsync();
	}

	protected override void ConfigureWebHost(IWebHostBuilder builder)
	{
		builder.UseEnvironment("Testing");

		// The database must be part of the URL: Aspire then registers IMongoDatabase
		var mongo = _mongo is null ? Environment.GetEnvironmentVariable("TEST_MONGO_URL")!
			: new UriBuilder(_mongo.GetConnectionString()) { Path = "/tests", Query = "authSource=admin" }.Uri.ToString();
		builder.UseSetting("ConnectionStrings:MongoDB", mongo);
		builder.UseSetting("ConnectionStrings:Redis", _redis?.GetConnectionString() ?? Environment.GetEnvironmentVariable("TEST_REDIS_URL")!);

		builder.ConfigureTestServices(services =>
		{
			services.AddAuthentication(options =>
				{
					options.DefaultScheme = TestAuthHandler.SchemeName;
					options.DefaultAuthenticateScheme = TestAuthHandler.SchemeName;
					options.DefaultChallengeScheme = TestAuthHandler.SchemeName;
				})
				.AddScheme<AuthenticationSchemeOptions, TestAuthHandler>(TestAuthHandler.SchemeName, _ => { });

			// Typed client of IJokeAdapter: its name is the type name
			services.AddHttpClient("IJokeAdapter").ConfigurePrimaryHttpMessageHandler(() => JokeApi);
		});
	}

	/// <summary>Client authenticated as <paramref name="user" /> (preferred_username).</summary>
	public HttpClient CreateClientFor(string user)
	{
		var client = CreateClient();
		client.DefaultRequestHeaders.Add(TestAuthHandler.UserHeader, user);
		return client;
	}
}
