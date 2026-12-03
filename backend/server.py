"""Siasat backend entry point.   python server.py   ->  http://localhost:3001"""
from flask import Flask, jsonify
from flask_cors import CORS
from werkzeug.exceptions import HTTPException

import config
from routes import bp


def create_app():
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = config.MAX_UPLOAD_MB * 1024 * 1024
    CORS(app, origins=config.CORS_ORIGINS)
    app.register_blueprint(bp)

    @app.errorhandler(HTTPException)
    def http_error(err):  # JSON instead of an HTML error page (e.g. 413 too large, 404, 405)
        message = "File is too large." if err.code == 413 else err.description
        return jsonify({"error": message}), err.code

    @app.errorhandler(Exception)
    def unexpected_error(err):
        print(f"[server] unexpected error: {err!r}")
        return jsonify({"error": "Unexpected server error. Check the backend window for details."}), 500

    return app


app = create_app()

if __name__ == "__main__":
    print(f"Backend running at http://localhost:{config.PORT}  (check http://localhost:{config.PORT}/health)")
    app.run(host="127.0.0.1", port=config.PORT, debug=config.DEBUG)
