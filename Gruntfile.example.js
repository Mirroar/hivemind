// Copy this file to `Gruntfile.cjs` (gitignored) and add your account information;
// `npm run deploy` and `grunt screeps --gruntfile Gruntfile.cjs` use that file.
module.exports = function (grunt) {
	grunt.loadNpmTasks('grunt-screeps');

	grunt.registerTask('default', ['screeps']);

	grunt.initConfig({
		screeps: {
			options: {
				// Add your screeps account information here.
				email: 'YOUR SCREEPS EMAIL',
				token: 'YOUR SCREEPS API TOKEN',

				// Uncomment the following line if you want the code to be deployed to the season server instead of the main world.
				// server: 'season',

				branch: 'default',
				ptr: false,
			},
			dist: {
				src: ['packages/bot/dist/*.js', 'packages/bot/dist/*.js.map'],
			},
		},
	});
};
