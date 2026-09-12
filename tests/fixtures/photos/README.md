`rotated-quadrants.heic` is a synthetic four-color 96×64 image created locally
with Sharp, tagged EXIF orientation 6, then encoded using macOS `sips -s format
heic`. The resulting HEIC carries an `irot` item transform and decodes to 64×96.
It contains no person or user data. This fixture verifies actual HEVC decoding,
primary-image selection and orientation without requiring a system HEIC codec.
