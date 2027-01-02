package online.nexusward.game;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

public final class UpdateFile extends ContentProvider {
    static final Uri URI=Uri.parse("content://online.nexusward.game.update/Nexus-Ward.apk");
    static final String TYPE="application/vnd.android.package-archive";
    private File apk() {return new File(getContext().getCacheDir(),"Nexus-Ward.apk");}
    @Override public boolean onCreate(){return true;}
    @Override public String getType(Uri uri){return URI.equals(uri) ? TYPE : null;}
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode) throws FileNotFoundException {
        if (!URI.equals(uri) || !"r".equals(mode)) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(apk(),ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri uri,String[] projection,String where,String[] args,String order){
        if(!URI.equals(uri))return null;
        MatrixCursor c=new MatrixCursor(projection==null?new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE}:projection);
        MatrixCursor.RowBuilder row=c.newRow();
        for(String column:c.getColumnNames()) {
            if(OpenableColumns.DISPLAY_NAME.equals(column))row.add(apk().getName());
            else if(OpenableColumns.SIZE.equals(column))row.add(apk().length());
            else row.add(null);
        }
        return c;
    }
    @Override public Uri insert(Uri uri, ContentValues values){throw new UnsupportedOperationException();}
    @Override public int delete(Uri uri,String where,String[] args){throw new UnsupportedOperationException();}
    @Override public int update(Uri uri,ContentValues v,String where,String[] args){throw new UnsupportedOperationException();}
}
