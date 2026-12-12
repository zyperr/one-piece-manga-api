"use strict";

// Starts Swagger UI (swagger-ui-bundle.js, served from /docs/assets) on the document of this same API.
// "Try it out" only runs GET operations: the ones that write (POST /api/v1/chapters, /auth, /account) are
// documented but have no button to run them, so nobody creates a chapter or a key by one click here.
// The key typed in "Authorize" lives only in this page: it is not kept in web storage.

window.ui = window.SwaggerUIBundle({
    url: "/openapi.json",
    dom_id: "#swagger-ui",
    presets: [window.SwaggerUIBundle.presets.apis],
    layout: "BaseLayout",
    supportedSubmitMethods: ["get"],
    tryItOutEnabled: false, // each operation has its "Try it out" button
    persistAuthorization: false,
    displayRequestDuration: true,
    deepLinking: true,
    validatorUrl: null, // no calls to an online validator
});
