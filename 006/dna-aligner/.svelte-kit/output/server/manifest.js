export const manifest = (() => {
function __memo(fn) {
	let value;
	return () => value ??= (value = fn());
}

return {
	appDir: "_app",
	appPath: "_app",
	assets: new Set(["favicon.png"]),
	mimeTypes: {".png":"image/png"},
	_: {
		client: {start:"_app/immutable/entry/start.LTZjTtkU.js",app:"_app/immutable/entry/app.C-4ff1pA.js",imports:["_app/immutable/entry/start.LTZjTtkU.js","_app/immutable/chunks/C1yl1URY.js","_app/immutable/chunks/D2tLJygL.js","_app/immutable/chunks/CVqs8zgC.js","_app/immutable/entry/app.C-4ff1pA.js","_app/immutable/chunks/D2tLJygL.js","_app/immutable/chunks/CQMdsHh1.js","_app/immutable/chunks/CVqs8zgC.js","_app/immutable/chunks/DOIxzniP.js","_app/immutable/chunks/X7mQGIFD.js","_app/immutable/chunks/BdxCAAqW.js","_app/immutable/chunks/Bpp0RDg4.js"],stylesheets:[],fonts:[],uses_env_dynamic_public:false},
		nodes: [
			__memo(() => import('./nodes/0.js')),
			__memo(() => import('./nodes/1.js'))
		],
		remotes: {
			
		},
		routes: [
			
		],
		prerendered_routes: new Set(["/","/align","/heatmap","/history","/mutations","/primer","/timeline"]),
		matchers: async () => {
			
			return {  };
		},
		server_assets: {}
	}
}
})();
