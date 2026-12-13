using System.Text.Json;
using Example.Api.Web.Endpoints;
using Example.Api.Web.Technical.Extensions;

namespace Example.Api.Web.Start;

/// <summary>
///     Application Initializer
/// </summary>
public static class AppRuntime
{
	/// <summary>
	///     Initialize runtime middlewares and endpoints
	/// </summary>
	public static WebApplication Initialize(this WebApplication app)
	{
		app.UseExceptionHandler();

		// Health checks
		app.MapDefaultEndpoints();

		app.UseCors();

		app.UseAuthentication();
		app.UseAuthorization();

		if (!app.Configuration.GetValue<bool>("Authentication:RequireLogin")) app.MapAppOpenApi();

		app.MapHub<TodoHub>(TodoHub.Path, options => options.CloseOnAuthenticationExpiration = true)
			.RequireAuthorization();
		app.MapTodoEndpoints();
		app.MapJokeEndpoints();

		if (!app.Environment.IsProduction()) return app;

		// Keep the runtime config with its own ReplicaSet, including when an older pod restarts.
		if (app.Configuration["Frontend:Version"] is { Length: > 0 } version)
		{
			var config = JsonSerializer.Serialize(new
			{
				environment = "prod",
				version,
				oidc = new
				{
					authority = $"{app.Configuration["services:keycloak:https:0"]}/realms/{app.Configuration["Keycloak:Realm"]}",
					clientId = app.Configuration["Frontend:ClientId"] ?? throw new InvalidOperationException("Missing Frontend:ClientId"),
					scope = "openid profile email",
					redirectPath = "/auth/callback",
					postLogoutRedirectPath = "/",
					silentRedirectPath = "/auth/silent-callback"
				}
			});
			app.MapGet("/conf.js", (HttpResponse response) =>
			{
				response.Headers.CacheControl = "no-store";
				return Results.Text($"window.example = {{ config: {{ ...{config}, endpoints: {{ core: window.location.origin }} }} }};", "application/javascript");
			});
		}

		// Serve the SPA (front built into wwwroot)
		var files = new StaticFileOptions
		{
			OnPrepareResponse = context =>
			{
				if (context.File.Name is "conf.js" or "index.html")
					context.Context.Response.Headers.CacheControl = "no-store";
			}
		};
		app.UseStaticFiles(files);

		app.MapWhen(ctx => ctx.GetEndpoint() is null && !ctx.Request.Path.StartsWithSegments("/api"), appBuilder =>
		{
			appBuilder.UseRouting();
			appBuilder.UseEndpoints(ep => { ep.MapFallbackToFile("index.html", files); });
		});

		return app;
	}
}
