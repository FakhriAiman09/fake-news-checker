import base64
import io

from PIL import Image

from provenance import inspect_image


def png_bytes(extra=b""):
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), "red").save(buf, "PNG")
    return buf.getvalue() + extra


def b64(data):
    return base64.b64encode(data).decode()


def jpeg_with_exif(make="Canon", model="EOS R5", software=None, exposure=True):
    exif = Image.Exif()
    exif[271], exif[272] = make, model
    if software:
        exif[305] = software
    if exposure:
        ifd = exif.get_ifd(0x8769)
        ifd[33434] = (1, 250)
        ifd[34855] = 200
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), "blue").save(buf, "JPEG", exif=exif)
    return buf.getvalue()


def test_plain_image_has_no_signal():
    r = inspect_image(b64(png_bytes()))
    assert r["verdict"] == "none" and r["aiMarkers"] == []
    assert "says nothing either way" in r["summary"]


def test_embedded_ai_label_is_detected():
    r = inspect_image(b64(png_bytes(b"<x:DigitalSourceType>trainedAlgorithmicMedia</x:DigitalSourceType>")))
    assert r["verdict"] == "ai_marker"
    assert any("AI-generated" in m for m in r["aiMarkers"])


def test_generator_names_in_metadata_are_detected():
    assert inspect_image(b64(png_bytes(b"made with Midjourney v6")))["verdict"] == "ai_marker"


def test_software_tag_naming_an_ai_tool():
    r = inspect_image(b64(jpeg_with_exif(software="Stable Diffusion XL")))
    assert r["verdict"] == "ai_marker"


def test_camera_exif_is_a_mild_signal():
    r = inspect_image(b64(jpeg_with_exif()))
    assert r["exif"]["make"] == "Canon" and r["exif"]["hasCamera"]
    assert r["verdict"] == "camera_metadata"
    assert "forged" in r["summary"]


def test_c2pa_manifest_presence_is_reported():
    r = inspect_image(b64(png_bytes(b"....jumb....c2pa....")))
    assert r["c2pa"]["present"] is True


def test_garbage_and_empty_input_never_raise():
    assert inspect_image("")["checked"] is False
    assert inspect_image("!!!not base64!!!")["verdict"] == "none"
    assert inspect_image(b64(b"definitely not an image"))["verdict"] == "none"
