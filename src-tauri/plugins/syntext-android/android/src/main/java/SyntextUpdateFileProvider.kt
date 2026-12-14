package dev.syntext.android

import androidx.core.content.FileProvider

/*
    Shares a downloaded update with the system installer. It is its own class because the app's
    generated manifest already declares androidx's FileProvider, and the manifest merger only
    allows one provider entry per class name.
*/
class SyntextUpdateFileProvider : FileProvider()
