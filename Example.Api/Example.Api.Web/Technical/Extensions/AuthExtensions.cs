namespace Example.Api.Web.Technical.Extensions;

/// <summary>
///     Authentication: bearer tokens issued by Keycloak
/// </summary>
public static class AuthExtensions
{
	/// <summary>Name of the Keycloak resource, resolved by service discovery (<c>services:keycloak:*</c>).</summary>
	public const string KeycloakServiceName = "keycloak";

	/// <summary>
	///     Validates the JWT of the front (realm <c>Keycloak:Realm</c>, audience <c>Keycloak:Audience</c>)
	/// </summary>
	public static IHostApplicationBuilder AddAppAuthentication(this IHostApplicationBuilder builder)
	{
		var realm = builder.Configuration["Keycloak:Realm"] ?? throw new InvalidOperationException("Keycloak:Realm is required");
		var audience = builder.Configuration["Keycloak:Audience"] ?? throw new InvalidOperationException("Keycloak:Audience is required");

		// The Keycloak backchannel (metadata, signing keys) calls https+http://keycloak: resolve it with service discovery
		builder.Services.AddServiceDiscovery();
		builder.Services.ConfigureHttpClientDefaults(http => http.AddServiceDiscovery());

		builder.Services.AddAuthentication()
			.AddKeycloakJwtBearer(KeycloakServiceName, realm, options =>
			{
				options.Audience = audience;
				// The authority is a service discovery URL (https+http://keycloak/...), not the issuer of the tokens:
				// the issuer is the public URL of Keycloak, i.e. the endpoint behind services:keycloak.
				var keycloakUrl = builder.Configuration[$"services:{KeycloakServiceName}:https:0"] ?? builder.Configuration[$"services:{KeycloakServiceName}:http:0"];
				if (keycloakUrl is not null)
				{
					var issuer = $"{keycloakUrl.TrimEnd('/')}/realms/{realm}";
					options.TokenValidationParameters.ValidIssuer = issuer;
					// The production metadata validator requires a literal HTTPS URI.
					if (!builder.Environment.IsDevelopment()) options.Authority = issuer;
				}
				// Keep the claims as Keycloak issues them (preferred_username, sub)
				options.MapInboundClaims = false;
				// Browser WebSocket and EventSource clients cannot set an Authorization header.
				var previous = options.Events.OnMessageReceived;
				options.Events.OnMessageReceived = async context =>
				{
					await previous(context);
					var request = context.Request;
					if (context.Token is null && request.Path == Endpoints.TodoHub.Path &&
						!request.Headers.ContainsKey("Authorization") && request.Query.TryGetValue("access_token", out var token))
						context.Token = token;
				};
				// Keycloak runs over http in development (Aspire container)
				if (builder.Environment.IsDevelopment()) options.RequireHttpsMetadata = false;
			});

		builder.Services.AddAuthorization();

		return builder;
	}
}
