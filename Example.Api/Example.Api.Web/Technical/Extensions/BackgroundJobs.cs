using Hangfire;
using Hangfire.Mongo;
using Hangfire.Mongo.Migration;
using Hangfire.Mongo.Migration.Strategies;
using Hangfire.Mongo.Migration.Strategies.Backup;
using MongoDB.Driver;

namespace Example.Api.Web.Technical.Extensions;

internal static class BackgroundJobs
{
	public static void AddBackgroundJobs(this IHostApplicationBuilder builder)
	{
		builder.Services.AddHangfire((services, config) =>
		{
			var db = services.GetRequiredService<IMongoDatabase>();
			config.UseSimpleAssemblyNameTypeSerializer().UseRecommendedSerializerSettings()
				.UseMongoStorage(db.Client, db.DatabaseNamespace.DatabaseName, new MongoStorageOptions
				{
					Prefix = "hangfire",
					MigrationOptions = new MongoMigrationOptions
					{
						MigrationStrategy = ShouldRun(builder.Configuration) ? new MigrateMongoMigrationStrategy() : new ThrowMongoMigrationStrategy(),
						BackupStrategy = new CollectionMongoBackupStrategy()
					},
					CheckQueuedJobsStrategy = CheckQueuedJobsStrategy.Poll,
					QueuePollInterval = TimeSpan.FromSeconds(2)
				});
		});

		builder.Services.AddHostedService<EmbeddedHangfireServer>();
	}

	// A projected volume changes in place after promotion. Missing or unreadable means inactive.
	internal static bool ShouldRun(IConfiguration configuration)
	{
		if (!configuration.GetValue("Hangfire:RunServer", true)) return false;
		var roleFile = configuration["Hangfire:RoleFile"];
		if (string.IsNullOrEmpty(roleFile)) return true;
		try { return File.ReadAllText(roleFile).Trim() == "active"; }
		catch (IOException) { return false; }
		catch (UnauthorizedAccessException) { return false; }
	}

	private sealed class EmbeddedHangfireServer(
		IConfiguration configuration, IServiceProvider services, ILogger<EmbeddedHangfireServer> logger) : BackgroundService
	{
		protected override async Task ExecuteAsync(CancellationToken stoppingToken)
		{
			BackgroundJobServer? server = null;
			using var timer = new PeriodicTimer(TimeSpan.FromSeconds(3));
			try
			{
				do
				{
					var active = ShouldRun(configuration);
					if (active && server is null)
					{
						var storage = services.GetRequiredService<JobStorage>();
						server = new BackgroundJobServer(new BackgroundJobServerOptions
						{
							Activator = new Hangfire.AspNetCore.AspNetCoreJobActivator(services.GetRequiredService<IServiceScopeFactory>()),
							Queues = [configuration["Hangfire:ServerQueue"] ?? "default"],
							WorkerCount = configuration.GetValue("Hangfire:WorkerCount", 2)
						}, storage);
						logger.LogInformation("Embedded Hangfire server started");
					}
					else if (!active && server is not null)
					{
						Stop(server);
						server = null;
						logger.LogInformation("Embedded Hangfire server stopped");
					}
				} while (await timer.WaitForNextTickAsync(stoppingToken));
			}
			finally { if (server is not null) Stop(server); }
		}

		// Dispose alone waits without limit, for example when MongoDB does not answer.
		// Hangfire gives the running jobs 15 s (ShutdownTimeout), then needs a moment to unregister the server.
		private void Stop(BackgroundJobServer server)
		{
			server.SendStop();
			if (!server.WaitForShutdown(TimeSpan.FromSeconds(16)))
				logger.LogWarning("Hangfire server still blocked after 16 s, stopping without it");
			server.Dispose();
		}
	}
}
