declare global {
	interface Window {
		example: {
			config: {
				environment?: "prod";
				version?: string;
				endpoints: {
					core: string;
				};
				oidc: {
					authority: string;
					clientId: string;
					scope: string;
					redirectPath: string;
					postLogoutRedirectPath: string;
					silentRedirectPath: string;
				};
			};
		};
	}
}

export {};
