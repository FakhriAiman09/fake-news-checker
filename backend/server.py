"""Siasat backend entry point.   python server.py   ->  http://localhost:3001"""
from flask import Flask
from flask_cors import CORS

import config
from routes import bp


def create_app():
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = config.MAX_UPLOAD_MB * 1024 * 1024
    CORS(app, origins=config.CORS_ORIGINS)
    app.register_blueprint(bp)
    return app


app = create_app()

if __name__ == "__main__":
    print(f"Backend running at http://localhost:{config.PORT}  (check http://localhost:{config.PORT}/health)")
    app.run(host="127.0.0.1", port=config.PORT, debug=config.DEBUG)
