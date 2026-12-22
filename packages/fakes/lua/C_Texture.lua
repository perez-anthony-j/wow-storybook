--- Atlas lookups. Every atlas name is reported as a 32 by 32 atlas covering
--- its whole file; the real dimensions are not known to fakes. With the
--- client's atlases the preview replaces GetAtlasInfo after the fakes run.

C_Texture = {}

function C_Texture.GetAtlasInfo(atlas)
  return {
    elementName = atlas,
    width = 32,
    height = 32,
    rawSize = CreateVector2D(32, 32),
    leftTexCoord = 0,
    rightTexCoord = 1,
    topTexCoord = 0,
    bottomTexCoord = 1,
    tilesHorizontally = false,
    tilesVertically = false,
  }
end
